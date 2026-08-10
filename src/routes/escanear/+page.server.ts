import { fail } from '@sveltejs/kit';
import { m } from '$lib/paraglide/messages.js';
import { normalizarIsbn } from '$lib/server/catalogo/normalizar';
import { buscarMetadatosPorIsbn } from '$lib/server/enriquecimiento/buscar';
import { resultadoDeConfirmacion } from '$lib/server/enriquecimiento/confirmacion';
import { registrarEscaneo } from '$lib/server/enriquecimiento/ingesta';
import { actualizarEjemplarEscaneado, borrarEjemplarEscaneado } from '$lib/server/ejemplares/escaneo';
import { crearSitio, sitiosDeLocalizacion } from '$lib/server/ejemplares/sitios';
import { localizacionesConUso, crearLocalizacion } from '$lib/server/admin/usuarios';
import { dondeEstaElIsbn } from '$lib/server/ejemplares/paradero';
import type { Actions, PageServerLoad } from './$types';

/**
 * El sitio elegido para escanear vive en una COOKIE, no en `sessionStorage`.
 *
 * Dar de alta una biblioteca entera es escanear cien libros seguidos que van todos
 * al mismo estante, así que la elección tiene que sobrevivir a todo: a cada
 * confirmación, a cerrar la pestaña y a volver mañana. `sessionStorage` no
 * sobrevivía a lo segundo, y en un teléfono el navegador lo descarta en cuanto la
 * pestaña pasa a segundo plano un rato.
 *
 * Y una cookie hace algo que `sessionStorage` NO puede: el servidor la lee y manda
 * el `<option>` correcto ya marcado, así que el selector aparece bien desde la
 * primera pintada, sin esperar a que corra el JavaScript.
 *
 * Por dispositivo y no por cuenta: quien escanea está de pie frente a UN estante con
 * SU teléfono, y la misma cuenta desde el portátil puede estar en otra cosa. Un
 * campo en `usuario` los ataría.
 */
const COOKIE_SITIO = 'escanear_sitio';

/**
 * Y la LOCALIZACIÓN, que antes no se elegía.
 *
 * La lista de sitios salía de `usuario.localizacionId` —la localización a la que
 * la cuenta pertenece— y eso dejaba fuera un caso real: quien crea una
 * localización nueva no se muda a ella, así que al escanear seguía viendo los
 * estantes de la vieja y no tenía cómo cargar libros en la nueva. Peor todavía,
 * «Crear nuevo sitio…» creaba SIN localización, o sea en la suya: el estante
 * nuevo caía en el sitio equivocado y sin avisar.
 *
 * Ahora se elige, y la elección manda sobre la pertenencia: se escanea donde uno
 * está de pie, que no siempre es donde vive su cuenta.
 */
const COOKIE_LOCALIZACION = 'escanear_localizacion';

// Un año: es una preferencia, no una sesión. No lleva `httpOnly` a propósito —no hay
// nada que proteger en un id de estante— pero sí `sameSite: 'lax'`, como el resto.
const COOKIE_SITIO_OPCIONES = {
  path: '/escanear', maxAge: 60 * 60 * 24 * 365, sameSite: 'lax' as const, httpOnly: false
};

export const load: PageServerLoad = async ({ locals, cookies }) => {
  if (!locals.usuario) return { localizaciones: [], sitios: [], localizacionElegida: '', sitioElegido: '' };

  const localizaciones = await localizacionesConUso();

  /*
    Las dos elecciones duran hasta que se cambien, y las dos se validan contra lo
    que existe de verdad: una localización borrada o un sitio que se fue dejarían
    el selector apuntando a algo que ya no está, y el primer escaneo fallaría con
    un mensaje que no explica nada.

    Sin cookie se cae a la localización de la cuenta, que es lo que acierta la
    primera vez para todo el mundo salvo quien acaba de crear otra.
  */
  const guardadaLoc = cookies.get(COOKIE_LOCALIZACION) ?? '';
  const localizacionId = localizaciones.some((l) => String(l.id) === guardadaLoc)
    ? Number(guardadaLoc)
    : locals.usuario.localizacionId;

  const sitios = await sitiosDeLocalizacion(localizacionId);

  const guardado = cookies.get(COOKIE_SITIO) ?? '';
  const sitioElegido = sitios.some((s) => String(s.id) === guardado) ? guardado : '';

  return {
    localizaciones,
    sitios,
    localizacionElegida: String(localizacionId),
    sitioElegido
  };
};

/** Recuerda el sitio en cuanto llega uno válido por formulario. */
function recordarSitio(cookies: import('@sveltejs/kit').Cookies, sitioId: number | null) {
  if (sitioId !== null) cookies.set(COOKIE_SITIO, String(sitioId), COOKIE_SITIO_OPCIONES);
}

function recordarLocalizacion(
  cookies: import('@sveltejs/kit').Cookies, localizacionId: number
) {
  cookies.set(COOKIE_LOCALIZACION, String(localizacionId), COOKIE_SITIO_OPCIONES);
  // El sitio guardado era de la localización anterior: dejarlo puesto haría que
  // el próximo escaneo cayera en un estante de otra casa. Se suelta y se vuelve
  // a elegir, que es lo que el `load` ya valida.
  cookies.delete(COOKIE_SITIO, COOKIE_SITIO_OPCIONES);
}

function isbnDe(datos: FormData) {
  return normalizarIsbn(String(datos.get('isbn') ?? ''));
}

function idDe(datos: FormData, campo: string) {
  const id = Number(datos.get(campo));
  return Number.isInteger(id) && id > 0 ? id : null;
}

export const actions: Actions = {
  consultar: async ({ request, locals, cookies }) => {
    if (!locals.usuario) return fail(401, { error: m.error_sesion_caducada() });
    const datos = await request.formData();
    const isbn = isbnDe(datos);
    const sitioId = String(datos.get('sitioId') ?? '');
    // Se recuerda ya acá y no solo al confirmar: si la consulta falla, la elección
    // no se pierde. Es el paso que se repite cien veces seguidas.
    recordarSitio(cookies, idDe(datos, 'sitioId'));
    if (!isbn) return fail(400, { error: m.escanear_error_isbn_invalido(), sitioId });
    // Dónde está ya, si está. Va en las DOS ramas: un libro que ya tenés es igual de
    // probable que no tenga datos en ningún proveedor.
    const yaEsta = await dondeEstaElIsbn(isbn);

    try {
      const resultado = await buscarMetadatosPorIsbn(isbn);
      if (!resultado) return { paso: 'sin-datos' as const, isbn, sitioId, yaEsta };
      return {
        paso: 'confirmar' as const, isbn, sitioId, yaEsta,
        libro: resultado.libro, tienePortada: resultado.portadaUrl !== null, resultado
      };
    } catch {
      return { paso: 'sin-datos' as const, isbn, sitioId, yaEsta };
    }
  },
  confirmar: async ({ request, locals, cookies }) => {
    if (!locals.usuario) return fail(401, { error: m.error_sesion_caducada() });
    const datos = await request.formData();
    const isbn = isbnDe(datos);
    const sitioEnFormulario = String(datos.get('sitioId') ?? '');
    recordarSitio(cookies, idDe(datos, 'sitioId'));
    if (!isbn) return fail(400, { error: m.escanear_error_isbn_caduco(), sitioId: sitioEnFormulario });
    const previsualizacion = resultadoDeConfirmacion(String(datos.get('metadatos') ?? ''), isbn);
    const sinDatos = datos.get('sinDatos') === '1';
    const conservarPrevisualizacion = (error: string) => fail(400, previsualizacion
      ? {
          paso: 'confirmar' as const, isbn, sitioId: sitioEnFormulario, error,
          libro: previsualizacion.libro, tienePortada: previsualizacion.portadaUrl !== null, resultado: previsualizacion
        }
      : { paso: 'sin-datos' as const, isbn, sitioId: sitioEnFormulario, error }
    );
    try {
      const sitioId = idDe(datos, 'sitioId');
      if (!sitioId) return conservarPrevisualizacion(m.escanear_error_sin_sitio());
      const resultado = await registrarEscaneo({
        isbn,
        propietarioId: locals.usuario.id,
        sitioId,
        notaEjemplar: String(datos.get('notaEjemplar') ?? ''),
        tituloProvisional: String(datos.get('tituloProvisional') ?? ''),
        buscar: previsualizacion
          ? async () => previsualizacion
          : sinDatos ? async () => null : undefined
      });
      if (resultado.estado === 'revision') return { paso: 'revision' as const, isbn, sitioId: sitioEnFormulario };
      return {
        paso: 'esperando' as const,
        sitioId: sitioEnFormulario,
        mensaje: resultado.enriquecido ? m.escanear_ejemplar_guardado() : m.escanear_guardado_sin_ficha(),
        ejemplar: resultado.estado === 'guardado' ? {
          id: resultado.ejemplarId, isbn, sitioId,
          // El `obraId` y el título con el que quedó guardado: sin ellos, la lista de
          // la sesión era una tira de ISBN sin forma de abrir ninguno para editarlo.
          obraId: resultado.obraId,
          titulo: resultado.titulo,
          notaEjemplar: String(datos.get('notaEjemplar') ?? '') || null,
          creado: resultado.creado.toISOString()
        } : null
      };
    } catch (error) {
      return conservarPrevisualizacion(error instanceof Error ? error.message : m.escanear_error_guardar_libro());
    }
  }
  ,
  editarEjemplar: async ({ request, locals }) => {
    if (!locals.usuario) return fail(401, { error: m.error_sesion_caducada() });
    const datos = await request.formData();
    const ejemplarId = idDe(datos, 'ejemplarId');
    const sitioId = idDe(datos, 'sitioId');
    if (!ejemplarId || !sitioId) return fail(400, { error: m.error_ejemplar_o_sitio_invalidos() });
    try {
      const notaEjemplar = String(datos.get('notaEjemplar') ?? '') || null;
      await actualizarEjemplarEscaneado(locals.usuario, ejemplarId, sitioId, notaEjemplar);
      return { ejemplarActualizado: { id: ejemplarId, sitioId, notaEjemplar } };
    } catch (error) {
      return fail(400, { error: error instanceof Error ? error.message : m.escanear_error_editar_ejemplar() });
    }
  },
  borrarEjemplar: async ({ request, locals }) => {
    if (!locals.usuario) return fail(401, { error: m.error_sesion_caducada() });
    const ejemplarId = idDe(await request.formData(), 'ejemplarId');
    if (!ejemplarId) return fail(400, { error: m.error_ejemplar_invalido() });
    try {
      await borrarEjemplarEscaneado(locals.usuario, ejemplarId);
      return { ejemplarBorradoId: ejemplarId };
    } catch (error) {
      return fail(400, { error: error instanceof Error ? error.message : m.escanear_error_borrar_ejemplar() });
    }
  },
  /**
   * Cambiar de localización: dónde estoy escaneando.
   *
   * Es una acción de servidor y no un `$state` del navegador porque la lista de
   * sitios la manda el servidor ya pintada —lo mismo que justifica la cookie del
   * sitio— y porque tiene que sobrevivir a cerrar la pestaña.
   */
  elegirLocalizacion: async ({ request, locals, cookies }) => {
    if (!locals.usuario) return fail(401, { error: m.error_sesion_caducada() });
    const localizacionId = idDe(await request.formData(), 'localizacionId');
    if (!localizacionId) return fail(400, { error: m.error_localizacion_invalida() });
    recordarLocalizacion(cookies, localizacionId);
  },

  /**
   * Crear una localización sin salir de acá.
   *
   * `crearLocalizacion` nunca comprobó el rol por dentro —la guarda estaba en la
   * pantalla de administración—, y `/sitios` ya la ofrece a cualquier cuenta por
   * el mismo motivo que vale acá: quien está cargando libros descubre que
   * necesita «Londres» justo cuando va a poner el primer estante ahí.
   *
   * Queda ELEGIDA al crearla, como pasa con el sitio: quien la acaba de crear es
   * porque va a escanear en ella.
   */
  crearLocalizacion: async ({ request, locals, cookies }) => {
    if (!locals.usuario) return fail(401, { error: m.error_sesion_caducada() });
    try {
      const creada = await crearLocalizacion(String((await request.formData()).get('nombre') ?? ''));
      recordarLocalizacion(cookies, creada.id);
      return { localizacionCreada: creada };
    } catch (e) {
      return fail(400, {
        error: e instanceof Error ? e.message : m.escanear_error_crear_localizacion()
      });
    }
  },

  crearSitio: async ({ request, locals, cookies }) => {
    if (!locals.usuario) return fail(401, { error: m.error_sesion_caducada() });
    try {
      const datos = await request.formData();
      // En la localización ELEGIDA, no en la de la cuenta. Sin esto, quien
      // escanea en otra casa creaba el estante en la suya y sin enterarse.
      const localizacionId = idDe(datos, 'localizacionId') ?? locals.usuario.localizacionId;
      const creada = await crearSitio(
        locals.usuario, String(datos.get('nombre') ?? ''), localizacionId
      );
      // Queda elegido: quien acaba de crear «Living, estante 3» es porque va a
      // escanear ahí. Obligarlo a elegirlo después es un paso de más.
      recordarSitio(cookies, creada.id);
      return { sitioCreado: creada };
    } catch (error) {
      return fail(400, { error: error instanceof Error ? error.message : m.escanear_error_crear_sitio() });
    }
  }
};
