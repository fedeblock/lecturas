import { error, fail } from '@sveltejs/kit';
import { m } from '$lib/paraglide/messages.js';
import { eq, asc } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { usuario, ejemplar, edicion, type EstadoLectura, type Visibilidad } from '$lib/server/db/schema';
import { obtenerFicha } from '$lib/server/catalogo/ficha';
import {
  estadoEdicion, editarEdicion, aplicarPropuestaAEdicion, ponerPortadaExterna, isbnDe
} from '$lib/server/catalogo/editar';
import { buscarMetadatosPorIsbn, guardarPortadaExterna } from '$lib/server/enriquecimiento';
import { recepcionParaFicha } from '$lib/server/goodreads';
import { resultadoDeConfirmacion } from '$lib/server/enriquecimiento/confirmacion';
import { guardarImagenSubida } from '$lib/server/imagenes';
import { normalizarIsbn } from '$lib/server/catalogo/normalizar';
import {
  lecturaAbierta, ultimaLectura, marcarEstado, releer, actualizarProgreso,
  actualizarProgresoPorPagina, quitarEstado, fijarFin, lecturasDeObra, borrarVuelta
} from '$lib/server/lecturas';
import { escribirNota, notasVisibles } from '$lib/server/lecturas/notas';
import { marcasPorEjemplar } from '$lib/server/lecturas/marcas';
import { moverEjemplar, sitiosAgrupados } from '$lib/server/ejemplares/sitios';
import { darDeBajaEjemplar } from '$lib/server/ejemplares/bajas';
import { destinatariosPosibles, recomendar } from '$lib/server/social/recomendaciones';
import { borrarResena, miResena, promedioDeObra, puntuar, resenasDeObra } from '$lib/server/social/resenas';
import { enriquecerEdicion } from '$lib/server/enriquecimiento/trabajos';
import { miembrosDeLocalizacion } from '$lib/server/social/miembros';
import { historialDeEjemplar, traspasar, borrarPrestamo } from '$lib/server/ejemplares/prestamos';
import { prestar, devolver } from '$lib/server/ejemplares/prestamos';
import { agregarALista, quitarDeLista, listasVisibles, listasDeObra } from '$lib/server/social/listas';
import { enviarCorreo } from '$lib/server/correo';
import { rutaEbook, nombreFichero } from '$lib/server/calibre/archivos';
import type { Actions, PageServerLoad } from './$types';

const ESTADOS_LECTURA: EstadoLectura[] = ['pendiente', 'leyendo', 'terminado', 'abandonado'];
const VISIBILIDADES: Visibilidad[] = ['privada', 'familia'];

// Number(null) es 0, y Number.isInteger(0) es true: un campo AUSENTE pasaría
// un chequeo que solo pidiera "es un entero". Todos los ids de esta página
// son seriales de Postgres, que empiezan en 1, así que exigir > 0 descarta
// ausente, '0' y negativos de una sola vez.
function idPositivo(valor: FormDataEntryValue | null): number | null {
  const n = Number(valor);
  return Number.isInteger(n) && n > 0 ? n : null;
}

// Mismo problema que idPositivo pero para un porcentaje: Number(null) es 0,
// que es un 0-100 válido, así que un campo `pct` ausente pondría en silencio
// el progreso de lectura del usuario en cero en vez de rechazar el envío.
function pctValido(valor: FormDataEntryValue | null): number | null {
  if (valor === null) return null;
  const n = Number(valor);
  return Number.isInteger(n) && n >= 0 && n <= 100 ? n : null;
}

// Una dirección de correo: una parte local, una arroba y un dominio con un
// punto. Se vuelve a validar en el servidor porque un cliente puede omitir
// la validación del formulario; no comprueba que el buzón exista.
const CORREO = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+$/;

export const load: PageServerLoad = async ({ params, locals }) => {
  const obraId = idPositivo(params.id);
  if (obraId === null) error(400, m.error_obra_invalida());

  const ficha = await obtenerFicha(obraId);
  if (!ficha) error(404, m.obra_no_encontrada());

  const u = locals.usuario!;
  const [preferencias] = await db.select({ emailEbooks: usuario.emailEbooks })
    .from(usuario).where(eq(usuario.id, u.id)).limit(1);

  // Estado de lectura y notas por edición: pocas ediciones por obra, así que
  // una consulta por edición es más simple que forzar un JOIN masivo.
  // La ÚLTIMA lectura, no la abierta: marcar "terminado" escribe `fin`, así
  // que con `lecturaAbierta` un libro recién terminado se mostraba idéntico a
  // uno que nadie tocó nunca — ningún botón de estado marcado y ninguna
  // valoración a la vista.
  const lecturas: Record<number, Awaited<ReturnType<typeof ultimaLectura>>> = {};
  const notas: Record<number, Awaited<ReturnType<typeof notasVisibles>>> = {};
  for (const e of ficha.ediciones) {
    lecturas[e.id] = await ultimaLectura(u.id, e.id);
    notas[e.id] = await notasVisibles(e.id, u.id);
  }

  const miembros = await miembrosDeLocalizacion(u.localizacionId);

  // El historial de préstamos de cada ejemplar FÍSICO. Los ebooks no se prestan,
  // así que no se pregunta por ellos: con una obra de tres ediciones digitales
  // serían tres consultas para tres listas vacías.
  const fisicos = ficha.ediciones.flatMap((e) =>
    e.ejemplares.filter((x) => x.tipo === 'fisico').map((x) => x.id)
  );
  const historial: Record<number, Awaited<ReturnType<typeof historialDeEjemplar>>> =
    Object.fromEntries(
      await Promise.all(
        fisicos.map(async (id) => [id, await historialDeEjemplar(id)] as const)
      )
    );

  // TODOS los sitios, de todas las localizaciones: mover un libro es justamente
  // poder llevarlo de la casa a la consulta. La ficha los agrupa por localización.
  const sitios = await sitiosAgrupados();

  // A quién se le puede recomendar: cualquier cuenta activa que no sea la propia.
  // A diferencia del «¿a quién?» de un préstamo, que se limita a los miembros de la
  // localización porque un libro físico se da en la mano.
  const destinatarios = await destinatariosPosibles(u);

  // listasVisibles trae toda lista familiar visible, pero agregarALista solo
  // deja escribir al dueño o, en una colaborativa familiar, a cualquiera. Si
  // el desplegable ofreciera las demás, elegirlas terminaría en un error de
  // permisos — mejor no ofrecerlas.
  const listas = (await listasVisibles(u.id)).filter(
    (l) => l.propietarioId === u.id || (l.colaborativa && l.visibilidad === 'familia')
  );

  // En qué listas ya está. El desplegable de abajo ofrece solo las que faltan:
  // agregar dos veces la misma obra no hace nada y ofrecerlo confunde.
  const enListas = await listasDeObra(u.id, obraId);
  const yaEsta = new Set(enListas.map((l) => l.id));

  // Qué ediciones se pueden editar desde acá, y cuáles además avisan.
  const edicion: Record<number, Awaited<ReturnType<typeof estadoEdicion>>> = {};
  for (const e of ficha.ediciones) edicion[e.id] = await estadoEdicion(e.id);

  // Las marcas de CADA ejemplar, no las de un ejemplar elegido por edición: la
  // ficha lista todos y cada uno tiene su «Leer». Con `resumenLectorPorEdicion`
  // —que sirve a una tarjeta, donde hay un libro y un número— las marcas de un
  // segundo ejemplar digital quedaban sin contador en ninguna pantalla.
  const marcasDeEjemplar = Object.fromEntries(
    await marcasPorEjemplar(
      u.id,
      ficha.ediciones.flatMap((e) =>
        e.ejemplares
          .filter((x) => x.tipo === 'digital')
          .map((x) => ({ id: x.id, edicionId: e.id, formatos: x.formatos }))
      )
    )
  );

  // SOLO la caché: una consulta local, sin salir a la red. El refresco lo
  // pide la página ya montada contra /obra/[id]/recepcion, porque
  // `data-sveltekit-preload-data="hover"` ejecuta este `load` con solo pasar
  // el mouse por una grilla de portadas — y con la consulta acá, un barrido
  // de mouse disparaba decenas de peticiones a Goodreads.
  const { recepcion, necesitaRefresco } = await recepcionParaFicha(obraId);

  // Las reseñas de la casa. La lista trae también la propia —va primera— así que
  // `miResena` es la misma fila leída aparte: la sección la necesita suelta para
  // cargar el diálogo, y buscarla en la lista desde la plantilla obligaría a
  // repetir el `usuarioId === u.id` en tres sitios.
  const [resenas, resenaPropia, promedio, vueltas] = await Promise.all([
    resenasDeObra(obraId, u.id),
    miResena(u, obraId),
    promedioDeObra(obraId),
    // Quién leyó esta obra y cuántas vueltas le dio cada uno. Es de la OBRA y no
    // de una edición, así que se pide una vez y no dentro del bucle de arriba.
    lecturasDeObra(obraId)
  ]);

  return {
    ficha,
    destinatarioEmail: preferencias?.emailEbooks ?? '',
    recepcion,
    necesitaRefresco,
    resenas,
    resenaPropia,
    promedio,
    vueltas,
    edicion,
    lecturas,
    marcasDeEjemplar,
    notas,
    miembros,
    historial,
    sitios,
    destinatarios,
    enListas,
    listas: listas.filter((l) => !yaEsta.has(l.id))
  };
};

/** El directorio de portadas propias, o un error legible si falta. */
function directorioPortadas(): string {
  const dir = process.env.PORTADAS_EXTERNAS_CACHE_PATH;
  if (!dir) throw new Error('PORTADAS_EXTERNAS_CACHE_PATH is missing from the environment.');
  return dir;
}

/** Un entero de un campo de formulario, o null. */
function enteroDe(valor: FormDataEntryValue | null): number | null {
  const n = Number(valor);
  return Number.isInteger(n) && n > 0 ? n : null;
}

export const actions: Actions = {
  editarFicha: async ({ request, locals }) => {
    if (!locals.usuario) return fail(401, { error: m.error_sesion_caducada() });
    const datos = await request.formData();
    const edicionId = idPositivo(datos.get('edicionId'));
    if (edicionId === null) return fail(400, { error: m.error_edicion_invalida() });

    try {
      await editarEdicion(edicionId, {
        titulo: String(datos.get('titulo') ?? ''),
        // Separados por coma: es la forma en que ya entran por CSV y por
        // Calibre, así que es la que la gente escribe sin pensarlo.
        autores: String(datos.get('autores') ?? '')
          .split(',').map((a) => a.trim()).filter(Boolean),
        editorial: String(datos.get('editorial') ?? ''),
        anio: enteroDe(datos.get('anio')),
        paginas: enteroDe(datos.get('paginas')),
        isbn: String(datos.get('isbn') ?? ''),
        idioma: String(datos.get('idioma') ?? '') || undefined,
        sinopsis: String(datos.get('sinopsis') ?? '')
      });
    } catch (e) {
      return fail(400, { error: e instanceof Error ? e.message : m.obra_error_guardar_ficha() });
    }
  },

  /**
   * Pide los datos al proveedor y los DEVUELVE para confirmar, sin escribir
   * nada. Un proveedor que trae un título peor que el escrito a mano no
   * debería ganar por defecto.
   */
  buscarIsbn: async ({ request, locals }) => {
    if (!locals.usuario) return fail(401, { error: m.error_sesion_caducada() });
    const datos = await request.formData();
    const edicionId = idPositivo(datos.get('edicionId'));
    if (edicionId === null) return fail(400, { error: m.error_edicion_invalida() });

    // El ISBN puede venir escrito en el momento: exigir guardarlo primero
    // obligaba a dos pasos para lo que es uno solo, y las fichas que más
    // necesitan esto —las que el escaneo dejó sin metadatos— a veces no lo
    // tienen todavía.
    const escrito = normalizarIsbn(String(datos.get('isbn') ?? ''));
    const isbn = escrito ?? (await isbnDe(edicionId));
    if (!isbn) {
      return fail(400, { desde: 'isbn', error: m.obra_error_isbn_vacio() });
    }

    const encontrado = await buscarMetadatosPorIsbn(isbn);
    if (!encontrado) {
      return fail(404, {
        desde: 'isbn',
        error: `No encontramos datos para el ISBN ${isbn} en ninguna de nuestras fuentes.`
      });
    }

    return {
      propuesta: { edicionId, isbn, serializado: JSON.stringify(encontrado), datos: encontrado }
    };
  },

  /** Aplica lo confirmado. Revalida contra el ISBN guardado, no contra el enviado. */
  aplicarIsbn: async ({ request, locals }) => {
    if (!locals.usuario) return fail(401, { error: m.error_sesion_caducada() });
    const datos = await request.formData();
    const edicionId = idPositivo(datos.get('edicionId'));
    if (edicionId === null) return fail(400, { error: m.error_edicion_invalida() });

    // El ISBN de la propuesta viaja con ella: puede no estar guardado todavía,
    // porque `buscarIsbn` acepta uno escrito en el momento.
    const isbn = normalizarIsbn(String(datos.get('isbn') ?? '')) ?? (await isbnDe(edicionId));
    const propuesta = isbn
      ? resultadoDeConfirmacion(String(datos.get('serializado') ?? ''), isbn)
      : null;
    if (!propuesta) return fail(400, { error: m.obra_error_propuesta_caducada() });

    try {
      await aplicarPropuestaAEdicion(edicionId, {
        titulo: propuesta.libro.titulo,
        autores: propuesta.libro.autores,
        editorial: propuesta.libro.editorial,
        anio: propuesta.libro.anio,
        paginas: propuesta.libro.paginas,
        isbn,
        idioma: propuesta.libro.idioma,
        sinopsis: propuesta.libro.sinopsis
      });

      // La portada del proveedor es opcional: que no haya no invalida el resto.
      if (propuesta.portadaUrl) {
        const nombre = await guardarPortadaExterna({
          url: propuesta.portadaUrl, directorio: directorioPortadas()
        });
        if (nombre) await ponerPortadaExterna(edicionId, nombre);
      }
    } catch (e) {
      return fail(400, { error: e instanceof Error ? e.message : m.obra_error_aplicar() });
    }
  },

  /** Sube una portada propia. Mismo endurecimiento que la imagen de una lista. */
  portadaPropia: async ({ request, locals }) => {
    if (!locals.usuario) return fail(401, { error: m.error_sesion_caducada() });
    const datos = await request.formData();
    const edicionId = idPositivo(datos.get('edicionId'));
    if (edicionId === null) return fail(400, { error: m.error_edicion_invalida() });

    const fichero = datos.get('portada');
    if (!(fichero instanceof File) || fichero.size === 0) {
      return fail(400, { error: m.obra_error_sin_imagen() });
    }

    try {
      // Nunca se guardan los bytes recibidos: `guardarImagenSubida` los pasa por
      // sharp y devuelve un WebP con nombre puesto por el servidor.
      // 32 bytes = 64 hex, que es la forma que `miniaturaPortadaExterna` exige
      // porque comparte directorio con las portadas que descarga el
      // enriquecimiento, nombradas con el SHA-256 de su URL.
      const nombre = await guardarImagenSubida(fichero, directorioPortadas(), { bytesNombre: 32 });
      await ponerPortadaExterna(edicionId, nombre);
    } catch (e) {
      return fail(400, { error: e instanceof Error ? e.message : m.obra_error_guardar_portada() });
    }
  },

  marcarLectura: async ({ request, locals }) => {
    if (!locals.usuario) return fail(401, { error: m.error_sesion_caducada() });
    const datos = await request.formData();
    const edicionId = idPositivo(datos.get('edicionId'));
    const estado = String(datos.get('estado'));

    if (edicionId === null || !ESTADOS_LECTURA.includes(estado as EstadoLectura)) {
      return fail(400, { error: m.obra_error_estado_invalido() });
    }

    try {
      await marcarEstado(locals.usuario.id, edicionId, estado as EstadoLectura);
    } catch (e) {
      return fail(400, { error: e instanceof Error ? e.message : m.obra_error_actualizar() });
    }
  },

  progreso: async ({ request, locals }) => {
    if (!locals.usuario) return fail(401, { error: m.error_sesion_caducada() });
    const datos = await request.formData();
    const edicionId = idPositivo(datos.get('edicionId'));

    const abierta = edicionId !== null ? await lecturaAbierta(locals.usuario.id, edicionId) : null;
    if (!abierta) return fail(400, { error: m.obra_error_sin_lectura_abierta() });

    // Dos formas de decir lo mismo, y la pantalla ofrece la que se pueda: la PÁGINA
    // cuando la edición sabe cuántas tiene —es como lo cuenta quien tiene el libro en
    // la mano— y el porcentaje cuando no. Lo que se guarda es siempre el porcentaje.
    const pagina = datos.get('pagina');
    if (pagina !== null && String(pagina) !== '') {
      const total = idPositivo(datos.get('totalPaginas'));
      try {
        await actualizarProgresoPorPagina(
          abierta.id, locals.usuario.id, Number(pagina), total ?? 0
        );
        return { progresoPuesto: true };
      } catch (e) {
        return fail(400, { error: e instanceof Error ? e.message : m.obra_error_actualizar() });
      }
    }

    const pct = pctValido(datos.get('pct'));
    if (pct === null) return fail(400, { error: m.obra_error_progreso_rango() });

    try {
      await actualizarProgreso(abierta.id, locals.usuario.id, pct);
      return { progresoPuesto: true };
    } catch (e) {
      return fail(400, { error: e instanceof Error ? e.message : m.obra_error_actualizar() });
    }
  },

  /**
   * Empezar otra vuelta sobre un libro ya leído.
   *
   * La única puerta de la ficha que crea una segunda lectura de la misma edición. Los
   * tres botones de estado ya no lo hacen: corrigen la vigente. Separar las dos cosas
   * es lo que arregló el duplicado — ver el aviso de `marcarEstado`.
   */
  releer: async ({ request, locals }) => {
    if (!locals.usuario) return fail(401, { error: m.error_sesion_caducada() });
    const edicionId = idPositivo((await request.formData()).get('edicionId'));
    if (edicionId === null) return fail(400, { error: m.error_edicion_invalida() });

    try {
      await releer(locals.usuario.id, edicionId);
      return { relecturaEmpezada: true };
    } catch (e) {
      return fail(400, { error: e instanceof Error ? e.message : m.obra_error_releer() });
    }
  },

  /**
   * Quitar el estado de lectura: el libro vuelve a no tener ninguno.
   *
   * Es el botón que faltaba y cuya ausencia produjo un duplicado real: sin apagado,
   * corregirse un clic equivocado obligaba a apretar otro estado, y eso bifurcaba una
   * relectura. Ver el aviso de `marcarEstado`.
   */
  quitarLectura: async ({ request, locals }) => {
    if (!locals.usuario) return fail(401, { error: m.error_sesion_caducada() });
    const edicionId = idPositivo((await request.formData()).get('edicionId'));
    if (edicionId === null) return fail(400, { error: m.error_edicion_invalida() });

    try {
      const perdido = await quitarEstado(locals.usuario.id, edicionId);
      return { estadoQuitado: perdido };
    } catch (e) {
      return fail(400, { error: e instanceof Error ? e.message : m.obra_error_quitar() });
    }
  },

  /**
   * Borra UNA vuelta desde «Quién lo leyó»: la `×` de una línea propia.
   *
   * Distinta de `?/quitarLectura`, que borra la ÚLTIMA y sirve para deshacer lo
   * recién hecho. Acá se ve el historial entero, así que lo que se borra puede
   * ser la vuelta de 2024.
   *
   * El `lecturaId` llega del formulario y por eso `borrarVuelta` filtra por
   * usuario: en esta sección los ids de las lecturas AJENAS están en la misma
   * página, así que la guarda no es teoría.
   */
  borrarVuelta: async ({ request, locals }) => {
    if (!locals.usuario) return fail(401, { error: m.error_sesion_caducada() });
    const lecturaId = idPositivo((await request.formData()).get('lecturaId'));
    if (lecturaId === null) return fail(400, { error: m.error_lectura_invalida() });

    try {
      const perdido = await borrarVuelta(locals.usuario.id, lecturaId);
      return { vueltaBorrada: perdido };
    } catch (e) {
      return fail(400, { error: e instanceof Error ? e.message : m.obra_error_borrar() });
    }
  },

  /**
   * La fecha en que se terminó. `marcarEstado` pone la de hoy, que es lo correcto por
   * defecto y falso muy a menudo: se cargan libros leídos hace años.
   */
  fechaFin: async ({ request, locals }) => {
    if (!locals.usuario) return fail(401, { error: m.error_sesion_caducada() });
    const datos = await request.formData();
    const edicionId = idPositivo(datos.get('edicionId'));
    const fecha = String(datos.get('fin') ?? '');
    if (edicionId === null || !fecha) return fail(400, { error: m.error_edicion_o_fecha_invalidas() });

    try {
      // `T12:00` y no la medianoche: un `new Date('2026-07-31')` se interpreta en UTC,
      // y en un huso al oeste eso cae el día anterior. El mediodía aguanta cualquiera.
      await fijarFin(locals.usuario.id, edicionId, new Date(`${fecha}T12:00:00`));
      return { fechaPuesta: true };
    } catch (e) {
      return fail(400, { error: e instanceof Error ? e.message : m.obra_error_cambiar_fecha() });
    }
  },

  /**
   * Pone o corrige la reseña propia sobre la OBRA.
   *
   * Reemplaza a `?/valorar`, que escribía `lectura.valoracion` —por lectura y
   * por edición— y exigía tener un estado de lectura puesto para poder puntuar.
   * Una obra con tres ediciones admitía tres puntajes distintos y la ficha, que
   * es de obra, no tenía forma de elegir cuál mostrar.
   *
   * El `obraId` sale de la RUTA y no del formulario: es la obra que se está
   * mirando, y aceptarlo del cuerpo sería dejar puntuar cualquier otra desde
   * acá sin ningún motivo.
   */
  puntuar: async ({ request, locals, params }) => {
    if (!locals.usuario) return fail(401, { error: m.error_sesion_caducada() });
    const obraId = idPositivo(params.id);
    if (obraId === null) return fail(400, { error: m.error_obra_invalida() });

    const datos = await request.formData();
    const puntaje = Number(datos.get('puntaje'));
    const texto = String(datos.get('texto') ?? '');

    try {
      await puntuar(locals.usuario, { obraId, puntaje, texto });
      return { resenaGuardada: true };
    } catch (e) {
      return fail(400, { error: e instanceof Error ? e.message : m.obra_error_guardar_resena() });
    }
  },

  /**
   * Borra la reseña propia. El deshacer de una estrella puesta por error, que
   * sin esto no existiría: el puntaje es `NOT NULL` con CHECK de 1 a 5, así que
   * «no opiné» es la ausencia de fila y no un cero.
   */
  borrarResena: async ({ locals, params }) => {
    if (!locals.usuario) return fail(401, { error: m.error_sesion_caducada() });
    const obraId = idPositivo(params.id);
    if (obraId === null) return fail(400, { error: m.error_obra_invalida() });

    await borrarResena(locals.usuario, obraId);
    return { resenaBorrada: true };
  },

  nota: async ({ request, locals }) => {
    if (!locals.usuario) return fail(401, { error: m.error_sesion_caducada() });
    const datos = await request.formData();
    const edicionId = idPositivo(datos.get('edicionId'));
    const texto = String(datos.get('texto') ?? '');
    const visibilidadCruda = String(datos.get('visibilidad') ?? 'privada');
    const visibilidad = VISIBILIDADES.includes(visibilidadCruda as Visibilidad)
      ? (visibilidadCruda as Visibilidad)
      : 'privada';

    if (edicionId === null) return fail(400, { error: m.error_edicion_invalida() });

    try {
      await escribirNota(locals.usuario.id, edicionId, texto, { visibilidad });
    } catch (e) {
      return fail(400, { error: e instanceof Error ? e.message : m.obra_error_guardar_nota() });
    }
  },

  mover: async ({ request, locals }) => {
    if (!locals.usuario) return fail(401, { error: m.error_sesion_caducada() });
    const datos = await request.formData();
    const ejemplarId = idPositivo(datos.get('ejemplarId'));
    const sitioId = idPositivo(datos.get('sitioId'));

    if (ejemplarId === null || sitioId === null) {
      return fail(400, { error: m.error_ejemplar_o_sitio_invalidos() });
    }

    try {
      await moverEjemplar(locals.usuario, ejemplarId, sitioId);
    } catch (e) {
      return fail(400, { error: e instanceof Error ? e.message : m.obra_error_mover() });
    }
  },

  /**
   * Dar de baja un ejemplar físico: el que se regaló, se perdió o se rompió.
   *
   * Qué pasa exactamente lo decide `darDeBajaEjemplar` mirando los préstamos, no
   * el formulario: sin historia se borra, con historia se retira. La pantalla no
   * ofrece elegir porque no es una preferencia.
   *
   * Devuelve `baja` para que la ficha pueda decir cuál de las dos ocurrió: «lo
   * borramos» y «lo retiramos, y su registro sigue» no son la misma noticia.
   */
  darDeBaja: async ({ request, locals }) => {
    if (!locals.usuario) return fail(401, { error: m.error_sesion_caducada() });
    const ejemplarId = idPositivo((await request.formData()).get('ejemplarId'));
    if (ejemplarId === null) return fail(400, { error: m.error_ejemplar_invalido() });

    try {
      return { baja: await darDeBajaEjemplar(locals.usuario, ejemplarId) };
    } catch (e) {
      return fail(400, { error: e instanceof Error ? e.message : m.obra_error_dar_de_baja() });
    }
  },

  /**
   * Recomendar la obra a otra cuenta, con el motivo escrito.
   *
   * `obraId` NO viene del formulario: se toma de la ruta. Es la obra que está
   * abierta, así que aceptarlo del cuerpo solo agregaría una forma de recomendar
   * algo distinto de lo que se está mirando.
   */
  recomendar: async ({ request, locals, params }) => {
    if (!locals.usuario) return fail(401, { error: m.error_sesion_caducada() });
    const datos = await request.formData();
    const obraId = idPositivo(params.id);
    const aUsuarioId = idPositivo(datos.get('aUsuarioId'));
    if (obraId === null || aUsuarioId === null) {
      return fail(400, { error: m.error_obra_o_destinatario_invalidos() });
    }

    try {
      const { aQuien } = await recomendar(locals.usuario, {
        obraId, aUsuarioId, mensaje: String(datos.get('mensaje') ?? '')
      });
      return { recomendado: aQuien };
    } catch (e) {
      return fail(400, { error: e instanceof Error ? e.message : m.obra_error_recomendar() });
    }
  },

  /**
   * «Buscar los datos» de una ficha mínima, ahora.
   *
   * Una edición que quedó como `scan-sin-metadata` —se escaneó el ISBN y ningún
   * proveedor contestó— se ve como un hueco: el título ES el ISBN. Quien lo está
   * mirando no tiene por qué esperar al cron de la noche.
   *
   * Es el MISMO camino que el cron: `enriquecerEdicion` reabre el trabajo encolado
   * y llama al mismo procesamiento, así que el resultado es idéntico. No hay una
   * segunda implementación que pueda quedarse vieja.
   *
   * Tarda lo que tarde la cascada de fuentes —del orden de un segundo si la
   * primera contesta, unos pocos más si hace falta caer hasta la última— así que
   * va síncrona a propósito: montar un trabajo en segundo plano para un libro
   * sería más maquinaria que la que hace falta.
   */
  enriquecer: async ({ request, locals }) => {
    if (!locals.usuario) return fail(401, { error: m.error_sesion_caducada() });
    const datos = await request.formData();
    const edicionId = idPositivo(datos.get('edicionId'));
    if (edicionId === null) return fail(400, { error: m.error_edicion_invalida() });

    try {
      const r = await enriquecerEdicion(edicionId);
      if (r.estado === 'enriquecida') return { enriquecida: true };
      if (r.estado === 'sin-datos') {
        return fail(404, {
          error: m.obra_error_isbn_desconocido()
        });
      }
      return fail(400, { error: r.motivo ?? m.obra_error_enriquecer() });
    } catch (e) {
      return fail(500, { error: e instanceof Error ? e.message : m.obra_error_enriquecer() });
    }
  },

  prestar: async ({ request, locals }) => {
    if (!locals.usuario) return fail(401, { error: m.error_sesion_caducada() });
    const datos = await request.formData();
    const ejemplarId = idPositivo(datos.get('ejemplarId'));
    if (ejemplarId === null) return fail(400, { error: m.error_ejemplar_invalido() });

    // idPositivo exige > 0, así que un destino vacío o inválido da null en
    // vez del 0 que dejaría pasar `Number('')`: sin esto, un 0 llegaría a la
    // fila como a_usuario_id y violaría la clave foránea.
    const usuarioId = idPositivo(datos.get('destinoUsuarioId')) ?? undefined;
    const texto = String(datos.get('destinoTexto') ?? '').trim() || undefined;
    const nota = String(datos.get('nota') ?? '').trim() || undefined;

    try {
      await prestar(locals.usuario, ejemplarId, { usuarioId, texto }, nota);
    } catch (e) {
      return fail(400, { error: e instanceof Error ? e.message : m.obra_error_prestar() });
    }
  },

  devolver: async ({ request, locals }) => {
    if (!locals.usuario) return fail(401, { error: m.error_sesion_caducada() });
    const datos = await request.formData();
    const ejemplarId = idPositivo(datos.get('ejemplarId'));
    if (ejemplarId === null) return fail(400, { error: m.error_ejemplar_invalido() });

    try {
      await devolver(locals.usuario, ejemplarId);
    } catch (e) {
      return fail(400, { error: e instanceof Error ? e.message : m.obra_error_devolver() });
    }
  },

  /**
   * Enviar un ebook a una dirección de correo, como adjunto.
   *
   * El fichero sale de la biblioteca de Calibre, igual que la descarga, así
   * que el mismo `rutaEbook` decide si existe y si está dentro de la
   * biblioteca. El destinatario es libre —puede ser la propia cuenta o la de
   * otra persona— y no hace falta que esté registrada acá.
   */
  enviarEmail: async ({ request, locals }) => {
    if (!locals.usuario) return fail(401, { error: m.error_sesion_caducada() });
    const datos = await request.formData();
    const ejemplarId = idPositivo(datos.get('ejemplarId'));
    const destinatario = String(datos.get('destinatario') ?? '').trim();
    const formato = String(datos.get('formato') ?? '').trim().toLowerCase();

    if (ejemplarId === null || !destinatario) {
      return fail(400, { error: m.obra_error_enviar_email() });
    }
    if (!CORREO.test(destinatario)) {
      return fail(400, { error: m.obra_error_destinatario_invalido() });
    }

    const [ej] = await db
      .select({ calibreBookId: ejemplar.calibreBookId, titulo: edicion.titulo, tipo: ejemplar.tipo })
      .from(ejemplar)
      .innerJoin(edicion, eq(edicion.id, ejemplar.edicionId))
      .where(eq(ejemplar.id, ejemplarId))
      .limit(1);

    if (!ej || ej.tipo !== 'digital' || !ej.calibreBookId) {
      return fail(404, { error: m.ruta_sin_descargable() });
    }

    // La biblioteca puede no estar montada o su `metadata.db` puede no estar
    // ahí: `rutaEbook` copiaría el fichero y lanzaría un ENOENT que no es
    // de la descarga sino de la configuración. Acá eso es un fallo controlado
    // de la acción, no un 500 del framework con la pila en el navegador.
    const biblioteca = process.env.CALIBRE_LIBRARY_PATH;
    if (!biblioteca?.trim()) return fail(500, { error: m.obra_error_enviar_email() });
    let ruta: string | null;
    try {
      ruta = await rutaEbook(biblioteca, ej.calibreBookId, formato);
    } catch {
      return fail(500, { error: m.obra_error_enviar_email() });
    }
    if (!ruta) return fail(404, { error: m.ruta_fichero_no_encontrado() });

    try {
      await enviarCorreo({
        a: destinatario,
        asunto: m.obra_enviar_email_asunto({ titulo: ej.titulo, formato: formato.toUpperCase() }),
        texto: m.obra_enviar_email_texto({ titulo: ej.titulo, formato: formato.toUpperCase() }),
        adjuntos: [{ path: ruta, filename: nombreFichero(ej.titulo, formato) }]
      });
    } catch (e) {
      return fail(500, { error: m.obra_error_enviar_email() });
    }

    try {
      await db.update(usuario).set({ emailEbooks: destinatario })
        .where(eq(usuario.id, locals.usuario.id));
    } catch {
      // SMTP ya aceptó el correo: un fallo de esta preferencia no debe invitar
      // a repetir el envío ni convertir su confirmación en un error.
      console.error('[email] Could not save the default ebook recipient.');
    }

    return { enviado: true };
  },

  // El libro pasó de quien lo tenía a otra persona sin volver a casa. Es lo mismo
  // que hace la pantalla de préstamos: el servicio es el que sabe cómo, acá solo
  // se leen los campos.
  traspasar: async ({ request, locals }) => {
    if (!locals.usuario) return fail(401, { error: m.error_sesion_caducada() });
    const datos = await request.formData();
    const ejemplarId = idPositivo(datos.get('ejemplarId'));
    if (ejemplarId === null) return fail(400, { error: m.error_ejemplar_invalido() });

    try {
      await traspasar(
        locals.usuario,
        ejemplarId,
        {
          usuarioId: idPositivo(datos.get('destinoUsuarioId')) ?? undefined,
          texto: String(datos.get('destinoTexto') ?? '')
        },
        String(datos.get('nota') ?? '') || undefined
      );
    } catch (e) {
      return fail(400, { error: e instanceof Error ? e.message : m.obra_error_pasar() });
    }
  },

  // Borra un préstamo del historial. Para el error de carga, no para cerrar uno.
  borrarPrestamo: async ({ request, locals }) => {
    if (!locals.usuario) return fail(401, { error: m.error_sesion_caducada() });
    const datos = await request.formData();
    const prestamoId = idPositivo(datos.get('prestamoId'));
    if (prestamoId === null) return fail(400, { error: m.error_prestamo_invalido() });

    try {
      await borrarPrestamo(locals.usuario, prestamoId);
    } catch (e) {
      return fail(400, { error: e instanceof Error ? e.message : m.obra_error_borrar_prestamo() });
    }
  },

  quitarLista: async ({ request, locals, params }) => {
    if (!locals.usuario) return fail(401, { error: m.error_sesion_caducada() });
    const datos = await request.formData();
    const listaId = idPositivo(datos.get('listaId'));
    const obraId = idPositivo(params.id);

    if (listaId === null || obraId === null) {
      return fail(400, { error: m.error_lista_u_obra_invalida() });
    }

    try {
      await quitarDeLista(locals.usuario, listaId, obraId);
    } catch (e) {
      return fail(400, { error: e instanceof Error ? e.message : m.obra_error_quitar_lista() });
    }
  },

  agregarLista: async ({ request, locals, params }) => {
    if (!locals.usuario) return fail(401, { error: m.error_sesion_caducada() });
    const datos = await request.formData();
    const listaId = idPositivo(datos.get('listaId'));
    const obraId = idPositivo(params.id);
    const comentario = String(datos.get('comentario') ?? '').trim() || undefined;

    if (listaId === null || obraId === null) {
      return fail(400, { error: m.error_lista_u_obra_invalida() });
    }

    try {
      await agregarALista(locals.usuario, listaId, obraId, comentario);
    } catch (e) {
      return fail(400, { error: e instanceof Error ? e.message : m.obra_error_agregar_lista() });
    }
  }
};
