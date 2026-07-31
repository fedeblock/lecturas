import { fail } from '@sveltejs/kit';
import { normalizarIsbn } from '$lib/server/catalogo/normalizar';
import { buscarMetadatosPorIsbn } from '$lib/server/enriquecimiento/buscar';
import { resultadoDeConfirmacion } from '$lib/server/enriquecimiento/confirmacion';
import { registrarEscaneo } from '$lib/server/enriquecimiento/ingesta';
import { actualizarEjemplarEscaneado, borrarEjemplarEscaneado } from '$lib/server/ejemplares/escaneo';
import { crearSitio, sitiosDeLocalizacion } from '$lib/server/ejemplares/sitios';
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

// Un año: es una preferencia, no una sesión. No lleva `httpOnly` a propósito —no hay
// nada que proteger en un id de estante— pero sí `sameSite: 'lax'`, como el resto.
const COOKIE_SITIO_OPCIONES = {
  path: '/escanear', maxAge: 60 * 60 * 24 * 365, sameSite: 'lax' as const, httpOnly: false
};

export const load: PageServerLoad = async ({ locals, cookies }) => {
  const sitios = locals.usuario
    ? await sitiosDeLocalizacion(locals.usuario.localizacionId)
    : [];

  // Se valida contra la lista real: un sitio borrado —o de otra localización, si la
  // cuenta se mudó— dejaría el selector apuntando a algo que ya no existe, y el
  // primer escaneo fallaría con un mensaje que no explica nada.
  const guardado = cookies.get(COOKIE_SITIO) ?? '';
  const sitioElegido = sitios.some((s) => String(s.id) === guardado) ? guardado : '';

  return { sitios, sitioElegido };
};

/** Recuerda el sitio en cuanto llega uno válido por formulario. */
function recordarSitio(cookies: import('@sveltejs/kit').Cookies, sitioId: number | null) {
  if (sitioId !== null) cookies.set(COOKIE_SITIO, String(sitioId), COOKIE_SITIO_OPCIONES);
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
    if (!locals.usuario) return fail(401, { error: 'Sesión caducada.' });
    const datos = await request.formData();
    const isbn = isbnDe(datos);
    const sitioId = String(datos.get('sitioId') ?? '');
    // Se recuerda ya acá y no solo al confirmar: si la consulta falla, la elección
    // no se pierde. Es el paso que se repite cien veces seguidas.
    recordarSitio(cookies, idDe(datos, 'sitioId'));
    if (!isbn) return fail(400, { error: 'Escribí o escaneá un ISBN válido.', sitioId });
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
    if (!locals.usuario) return fail(401, { error: 'Sesión caducada.' });
    const datos = await request.formData();
    const isbn = isbnDe(datos);
    const sitioEnFormulario = String(datos.get('sitioId') ?? '');
    recordarSitio(cookies, idDe(datos, 'sitioId'));
    if (!isbn) return fail(400, { error: 'El ISBN ya no es válido.', sitioId: sitioEnFormulario });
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
      if (!sitioId) return conservarPrevisualizacion('Elegí un sitio para esta sesión.');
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
        mensaje: resultado.enriquecido ? 'Ejemplar guardado.' : 'ISBN guardado para completar después.',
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
      return conservarPrevisualizacion(error instanceof Error ? error.message : 'No se pudo guardar el libro.');
    }
  }
  ,
  editarEjemplar: async ({ request, locals }) => {
    if (!locals.usuario) return fail(401, { error: 'Sesión caducada.' });
    const datos = await request.formData();
    const ejemplarId = idDe(datos, 'ejemplarId');
    const sitioId = idDe(datos, 'sitioId');
    if (!ejemplarId || !sitioId) return fail(400, { error: 'Ejemplar o sitio inválidos.' });
    try {
      const notaEjemplar = String(datos.get('notaEjemplar') ?? '') || null;
      await actualizarEjemplarEscaneado(locals.usuario, ejemplarId, sitioId, notaEjemplar);
      return { ejemplarActualizado: { id: ejemplarId, sitioId, notaEjemplar } };
    } catch (error) {
      return fail(400, { error: error instanceof Error ? error.message : 'No se pudo editar el ejemplar.' });
    }
  },
  borrarEjemplar: async ({ request, locals }) => {
    if (!locals.usuario) return fail(401, { error: 'Sesión caducada.' });
    const ejemplarId = idDe(await request.formData(), 'ejemplarId');
    if (!ejemplarId) return fail(400, { error: 'Ejemplar inválido.' });
    try {
      await borrarEjemplarEscaneado(locals.usuario, ejemplarId);
      return { ejemplarBorradoId: ejemplarId };
    } catch (error) {
      return fail(400, { error: error instanceof Error ? error.message : 'No se pudo borrar el ejemplar.' });
    }
  },
  crearSitio: async ({ request, locals, cookies }) => {
    if (!locals.usuario) return fail(401, { error: 'Sesión caducada.' });
    try {
      const creada = await crearSitio(locals.usuario, String((await request.formData()).get('nombre') ?? ''));
      // Queda elegido: quien acaba de crear «Living, estante 3» es porque va a
      // escanear ahí. Obligarlo a elegirlo después es un paso de más.
      recordarSitio(cookies, creada.id);
      return { sitioCreado: creada };
    } catch (error) {
      return fail(400, { error: error instanceof Error ? error.message : 'No se pudo crear el sitio.' });
    }
  }
};
