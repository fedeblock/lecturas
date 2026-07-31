import { asc, eq } from 'drizzle-orm';
import { db } from '../db';
import { autor, edicion, goodreadsObra, obraAutor } from '../db/schema';
import { crearClienteGoodreads, type ClienteGoodreads, type DatosGoodreads, type RespuestaGoodreads } from './cliente';
import { emparejarObra, type EdicionParaEmparejar, type Emparejamiento } from './emparejar';
import { URL_LIBRO } from './cliente';
import { aTextoPlano } from '../texto';

export const DIAS_FRESCA_OK = 30;
export const DIAS_FRESCA_SIN_COINCIDENCIA = 7;

const UNA_HORA_MS = 60 * 60 * 1000;
const UN_DIA_MS = 24 * UNA_HORA_MS;

/** Lo que la ficha muestra. Deliberadamente menos que lo que se guarda. */
export type RecepcionObra = {
  valoracion: number | null;
  valoraciones: number;
  resenas: number;
  /** Cinco enteros de 1 a 5 estrellas, o null si Goodreads no lo dio entero. */
  distribucion: number[] | null;
  generos: string[];
  serieTitulo: string | null;
  seriePosicion: string | null;
  /** Las de la edición que Goodreads emparejó, no las de la nuestra. */
  paginas: number | null;
  /** Ya en texto plano: se limpia al guardar, en `cliente.ts`. */
  descripcion: string | null;
  /** La página pública del libro. Derivada del `legacyId`, no guardada. */
  enlace: string;
};

type FilaFrescura = { estado: string; consultado: Date; proximoIntento: Date };

/**
 * La misma fórmula que `reintentar()` en `enriquecimiento/trabajos.ts`. Se
 * reutiliza a propósito: ese problema ya está resuelto y dos políticas de
 * reintento en el mismo proyecto divergen.
 */
export function proximoIntentoTrasError(intentos: number, ahora: Date): Date {
  const espera = Math.min(UN_DIA_MS, UNA_HORA_MS * Math.max(1, intentos + 1));
  return new Date(ahora.getTime() + espera);
}

export function estaFresca(fila: FilaFrescura, ahora: Date): boolean {
  if (fila.estado === 'error') return fila.proximoIntento > ahora;
  const dias = fila.estado === 'ok' ? DIAS_FRESCA_OK : DIAS_FRESCA_SIN_COINCIDENCIA;
  return fila.consultado.getTime() + dias * UN_DIA_MS > ahora.getTime();
}

type FilaRecepcion = {
  estado: string;
  legacyId: string | null;
  valoracion: number | null;
  valoraciones: number;
  resenas: number;
  distribucion: number[] | null;
  generos: string[] | null;
  serieTitulo: string | null;
  seriePosicion: string | null;
  paginas: number | null;
  descripcion: string | null;
};

/**
 * Lo que se muestra de una fila, si hay algo que mostrar.
 *
 * El criterio es `legacyId`, no `estado`: una fila con legacyId es una obra que
 * en algún momento se emparejó, y sus datos siguen ahí porque `guardarFallo`
 * hace un upsert parcial que no los pisa. Antes esto filtraba por
 * `estado !== 'ok'`, así que un único fallo transitorio escondía una
 * valoración perfectamente buena durante días — datos que estaban en la fila,
 * a la vista de un `select`, y que la ficha se negaba a mostrar.
 *
 * Una fila sin legacyId nunca tuvo datos: no hay bloque, y eso está bien.
 */
export function aRecepcion(fila: FilaRecepcion): RecepcionObra | null {
  if (!fila.legacyId) return null;
  return {
    valoracion: fila.valoracion,
    valoraciones: fila.valoraciones,
    resenas: fila.resenas,
    distribucion: fila.distribucion,
    generos: fila.generos ?? [],
    serieTitulo: fila.serieTitulo,
    seriePosicion: fila.seriePosicion,
    paginas: fila.paginas,
    descripcion: fila.descripcion,
    // No se guarda porque sería redundante: el legacyId ya la determina, y una
    // columna más sería un sitio más donde quedar desincronizado.
    enlace: `${URL_LIBRO}/${fila.legacyId}`
  };
}

/** Las ediciones de la obra con sus identificadores y autores. */
export async function edicionesParaEmparejar(obraId: number): Promise<EdicionParaEmparejar[]> {
  const ediciones = await db
    .select({
      id: edicion.id, titulo: edicion.titulo, isbn13: edicion.isbn13,
      asin: edicion.asin, goodreadsId: edicion.goodreadsId
    })
    .from(edicion)
    .where(eq(edicion.obraId, obraId))
    .orderBy(asc(edicion.id));

  // Los autores son de la obra, no de la edición, así que una sola consulta
  // vale para todas.
  const autores = await db
    .select({ nombre: autor.nombre })
    .from(obraAutor)
    .innerJoin(autor, eq(autor.id, obraAutor.autorId))
    .where(eq(obraAutor.obraId, obraId))
    .orderBy(asc(obraAutor.orden));

  const nombres = autores.map((a) => a.nombre);
  return ediciones.map((e) => ({ ...e, autores: nombres }));
}

/**
 * Empareja y trae los datos, con una segunda pasada si el id de Goodreads que
 * traía Calibre resultó inservible.
 */
async function resolver(
  ediciones: EdicionParaEmparejar[],
  cliente: ClienteGoodreads
): Promise<
  | { estado: 'ok'; emparejamiento: Emparejamiento; datos: DatosGoodreads }
  | { estado: 'vacio' }
  | { estado: 'fallo'; motivo: string }
> {
  let emparejamiento = await emparejarObra(ediciones, cliente);
  if (emparejamiento.estado !== 'ok') return emparejamiento;

  let datos: RespuestaGoodreads<DatosGoodreads> =
    await cliente.porLegacyId(emparejamiento.datos.legacyId);

  // El id de Calibre corta la cascada sin consultar nada. Si Goodreads dice
  // que no existe, se repite la cascada ignorándolo: así el ISBN de la edición
  // —que probablemente sí funciona— llega a probarse, en vez de que la obra
  // quede sin bloque para siempre reintentando el mismo id condenado.
  if (datos.estado === 'vacio' && emparejamiento.datos.via === 'calibre') {
    const segunda = await emparejarObra(ediciones, cliente, { saltarCalibre: true });
    if (segunda.estado !== 'ok') return segunda;
    emparejamiento = segunda;
    datos = await cliente.porLegacyId(segunda.datos.legacyId);
  }

  if (datos.estado !== 'ok') return datos;
  return { estado: 'ok', emparejamiento: emparejamiento.datos, datos: datos.datos };
}

/**
 * Consulta Goodreads y guarda el resultado.
 *
 * Nunca lanza: todo fallo termina en una fila con `estado = 'error'` o
 * `'sin-coincidencia'`, y devuelve lo que la fila siga teniendo —que puede ser
 * la valoración de un refresco anterior— o null si nunca hubo nada.
 */
export async function refrescarRecepcion(
  obraId: number,
  opciones: { cliente?: ClienteGoodreads } = {}
): Promise<RecepcionObra | null> {
  const cliente = opciones.cliente ?? crearClienteGoodreads();
  const ahora = new Date();

  // Todo va dentro del try, incluida la lectura de `intentos`. Cuando esa
  // consulta estaba fuera, un fallo transitorio de la base —un pool agotado
  // con varias fichas a la vez— la hacía lanzar desde acá, y esta función
  // rechazaba en contra de lo que promete su propio comentario.
  try {
    const [previa] = await db
      .select({ intentos: goodreadsObra.intentos })
      .from(goodreadsObra)
      .where(eq(goodreadsObra.obraId, obraId))
      .limit(1);
    const intentos = previa?.intentos ?? 0;

    /**
     * Guarda un desenlace sin datos. `sin-coincidencia` reinicia los intentos
     * y dura 7 días; `error` acumula intentos y aplica el backoff. La
     * distinción importa: son estados con vencimientos muy distintos, y
     * confundir «Goodreads no contesta» con «este libro no existe» dejaba
     * fichas sin bloque una semana por un corte de cinco minutos.
     *
     * El upsert es parcial a propósito: no pisa `legacyId`, `valoracion` ni
     * `generos`, así que `aRecepcion` puede seguir mostrando lo último bueno
     * mientras se reintenta.
     */
    async function guardarFallo(estado: 'sin-coincidencia' | 'error', mensaje: string | null) {
      const esError = estado === 'error';
      const fila = {
        obraId,
        estado,
        consultado: ahora,
        intentos: esError ? intentos + 1 : 0,
        proximoIntento: esError ? proximoIntentoTrasError(intentos, ahora) : ahora,
        ultimoError: mensaje
      };
      await db.insert(goodreadsObra).values(fila)
        .onConflictDoUpdate({ target: goodreadsObra.obraId, set: fila });

      // Se devuelve lo que la fila siga teniendo: un fallo no borra el bloque.
      const [actual] = await db.select().from(goodreadsObra)
        .where(eq(goodreadsObra.obraId, obraId)).limit(1);
      return actual ? aRecepcion(actual) : null;
    }

    const ediciones = await edicionesParaEmparejar(obraId);
    const resuelto = await resolver(ediciones, cliente);

    if (resuelto.estado === 'fallo') return await guardarFallo('error', resuelto.motivo);
    if (resuelto.estado === 'vacio') return await guardarFallo('sin-coincidencia', null);

    const { emparejamiento, datos } = resuelto;
    const fila = {
      obraId,
      edicionId: emparejamiento.edicionId,
      legacyId: emparejamiento.legacyId,
      // El workId del emparejamiento sale del autocompletado y puede faltar
      // (la vía 'calibre' no lo consulta); el de los datos completos manda.
      workId: datos.workId ?? emparejamiento.workId,
      via: emparejamiento.via,
      estado: 'ok' as const,
      valoracion: datos.valoracion,
      valoraciones: datos.valoraciones,
      resenas: datos.resenas,
      // A texto plano al ESCRIBIR, que es donde se puede prometer algo sobre la
      // columna: da igual quién haya construido el `DatosGoodreads`. Goodreads
      // solo ofrece la variante sin etiquetas en `__NEXT_DATA__`, y donde no
      // está manda HTML —5 de las 11 filas de la base de desarrollo entraron
      // así— que la plantilla escaparía y el lector vería como `<br/>`.
      // Idempotente: sobre texto ya limpio devuelve lo mismo.
      descripcion: datos.descripcion ? aTextoPlano(datos.descripcion) || null : null,
      generos: datos.generos,
      distribucion: datos.distribucion,
      serieTitulo: datos.serieTitulo,
      seriePosicion: datos.seriePosicion,
      paginas: datos.paginas,
      consultado: ahora,
      intentos: 0,
      proximoIntento: ahora,
      ultimoError: null
    };

    await db.insert(goodreadsObra).values(fila)
      .onConflictDoUpdate({ target: goodreadsObra.obraId, set: fila });

    return aRecepcion(fila);
  } catch (error) {
    // Último recurso: ni siquiera se pudo registrar el fallo. La ficha no se
    // entera y no queda ninguna promesa rechazada suelta.
    const motivo = error instanceof Error ? error.message : 'Fallo desconocido al consultar Goodreads.';
    // `proximoIntento` explícito: el default de la columna es `now()`, que
    // dejaría la fila vencida al instante y haría que la vista siguiente
    // reintentara sin ninguna espera.
    const fila = {
      estado: 'error' as const,
      consultado: ahora,
      proximoIntento: proximoIntentoTrasError(0, ahora),
      ultimoError: motivo
    };
    try {
      await db.insert(goodreadsObra).values({ obraId, ...fila })
        .onConflictDoUpdate({ target: goodreadsObra.obraId, set: fila });
    } catch {
      // La base no está. No hay nada más que hacer acá.
    }
    return null;
  }
}

/**
 * Evita que dos peticiones simultáneas a la misma obra disparen dos refrescos.
 * En proceso y sin persistencia: es una app familiar con un servidor.
 */
const refrescosEnCurso = new Map<number, Promise<RecepcionObra | null>>();

/** Está desactivado cuando lo dice el entorno; se puede forzar en pruebas. */
function estaDesactivado(explicito?: boolean): boolean {
  return explicito ?? process.env.GOODREADS_DESACTIVADO === '1';
}

export function refrescarUnaVez(
  obraId: number,
  opciones: { cliente?: ClienteGoodreads; desactivado?: boolean } = {}
): Promise<RecepcionObra | null> {
  if (estaDesactivado(opciones.desactivado)) return Promise.resolve(null);

  const enCurso = refrescosEnCurso.get(obraId);
  if (enCurso) return enCurso;

  const promesa = refrescarRecepcion(obraId, opciones)
    .finally(() => refrescosEnCurso.delete(obraId));
  refrescosEnCurso.set(obraId, promesa);
  return promesa;
}

/**
 * Lo que consume `load` de la ficha: SOLO la caché, una consulta local, sin
 * salir nunca a la red.
 *
 * No dispara el refresco, y eso es deliberado. `app.html` trae
 * `data-sveltekit-preload-data="hover"`, y el inicio, `Estante` y `FichaLibro`
 * son grillas de enlaces a `/obra/N`: pasar el mouse por encima ejecuta el
 * `load` de cada tarjeta. Con el refresco acá, un barrido de mouse lanzaba
 * decenas de peticiones a Goodreads que nadie pidió, y el rate-limit
 * consiguiente llenaba la caché de filas en `error`. El refresco lo pide la
 * página ya montada, contra `/obra/[id]/recepcion`.
 *
 * `necesitaRefresco` es falso si la fila está fresca o si Goodreads está
 * desactivado; en los dos casos lo cacheado se devuelve igual.
 */
export async function recepcionParaFicha(
  obraId: number,
  opciones: { ahora?: Date; desactivado?: boolean } = {}
): Promise<{ recepcion: RecepcionObra | null; necesitaRefresco: boolean }> {
  const ahora = opciones.ahora ?? new Date();

  const [fila] = await db.select().from(goodreadsObra)
    .where(eq(goodreadsObra.obraId, obraId)).limit(1);

  // Lo cacheado se sirve SIEMPRE que exista, fresco o no. Antes una fila
  // vencida se descartaba y se devolvía null: con GOODREADS_DESACTIVADO
  // puesto —lo que hay que hacer el día que rote la clave— al día 31 la
  // biblioteca entera perdía el bloque, obra por obra y sin ningún error.
  const recepcion = fila ? aRecepcion(fila) : null;

  if (estaDesactivado(opciones.desactivado)) return { recepcion, necesitaRefresco: false };
  if (fila && estaFresca(fila, ahora)) return { recepcion, necesitaRefresco: false };

  return { recepcion, necesitaRefresco: true };
}
