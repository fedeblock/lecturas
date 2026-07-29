import { asc, eq } from 'drizzle-orm';
import { db } from '../db';
import { autor, edicion, goodreadsObra, obraAutor } from '../db/schema';
import { crearClienteGoodreads, type ClienteGoodreads } from './cliente';
import { emparejarObra, type EdicionParaEmparejar } from './emparejar';

export const DIAS_FRESCA_OK = 30;
export const DIAS_FRESCA_SIN_COINCIDENCIA = 7;

const UNA_HORA_MS = 60 * 60 * 1000;
const UN_DIA_MS = 24 * UNA_HORA_MS;

/** Lo que la ficha muestra. Deliberadamente menos que lo que se guarda. */
export type RecepcionObra = {
  valoracion: number | null;
  valoraciones: number;
  generos: string[];
  serieTitulo: string | null;
  seriePosicion: string | null;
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

function aRecepcion(fila: {
  estado: string; valoracion: number | null; valoraciones: number;
  generos: string[] | null; serieTitulo: string | null; seriePosicion: string | null;
}): RecepcionObra | null {
  // Sin coincidencia o con error no hay bloque: la ficha se ve igual que antes
  // de esta entrega, sin hueco ni mensaje.
  if (fila.estado !== 'ok') return null;
  return {
    valoracion: fila.valoracion,
    valoraciones: fila.valoraciones,
    generos: fila.generos ?? [],
    serieTitulo: fila.serieTitulo,
    seriePosicion: fila.seriePosicion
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
 * Consulta Goodreads y guarda el resultado. Nunca lanza: todo fallo termina en
 * una fila con `estado = 'error'` y devuelve null, para que la ficha se pinte
 * sin el bloque en vez de romperse.
 */
export async function refrescarRecepcion(
  obraId: number,
  opciones: { cliente?: ClienteGoodreads } = {}
): Promise<RecepcionObra | null> {
  const cliente = opciones.cliente ?? crearClienteGoodreads();
  const ahora = new Date();

  const [previa] = await db
    .select({ intentos: goodreadsObra.intentos })
    .from(goodreadsObra)
    .where(eq(goodreadsObra.obraId, obraId))
    .limit(1);
  const intentos = previa?.intentos ?? 0;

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
    return null;
  }

  try {
    const ediciones = await edicionesParaEmparejar(obraId);
    const emparejamiento = await emparejarObra(ediciones, cliente);
    if (!emparejamiento) {
      return await guardarFallo('sin-coincidencia', null);
    }

    const datos = await cliente.porLegacyId(emparejamiento.legacyId);
    if (!datos) {
      return await guardarFallo('error', 'Goodreads no devolvió datos para el libro emparejado.');
    }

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
      descripcion: datos.descripcion,
      generos: datos.generos,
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
    try {
      return await guardarFallo(
        'error',
        error instanceof Error ? error.message : 'Fallo desconocido al consultar Goodreads.'
      );
    } catch {
      // Ni siquiera se pudo registrar el fallo. La ficha no se entera.
      return null;
    }
  }
}

/**
 * Evita que dos peticiones simultáneas a la misma obra disparen dos refrescos.
 * En proceso y sin persistencia: es una app familiar con un servidor.
 */
const refrescosEnCurso = new Map<number, Promise<RecepcionObra | null>>();

function refrescarUnaVez(
  obraId: number,
  opciones: { cliente?: ClienteGoodreads }
): Promise<RecepcionObra | null> {
  const enCurso = refrescosEnCurso.get(obraId);
  if (enCurso) return enCurso;

  const promesa = refrescarRecepcion(obraId, opciones)
    .finally(() => refrescosEnCurso.delete(obraId));
  refrescosEnCurso.set(obraId, promesa);
  return promesa;
}

/**
 * Lo que consume `load` de la ficha. Lee la caché —una consulta local— y, si
 * falta o venció, devuelve la promesa del refresco SIN esperarla, para que
 * SvelteKit la transmita. Así la ficha nunca depende de que Goodreads
 * responda: su TTFB queda igual que antes.
 */
export async function recepcionParaFicha(
  obraId: number,
  opciones: { cliente?: ClienteGoodreads; ahora?: Date; desactivado?: boolean } = {}
): Promise<{
  recepcion: RecepcionObra | null;
  refresco: Promise<RecepcionObra | null> | null;
}> {
  const ahora = opciones.ahora ?? new Date();

  const [fila] = await db.select().from(goodreadsObra)
    .where(eq(goodreadsObra.obraId, obraId)).limit(1);

  if (fila && estaFresca(fila, ahora)) {
    return { recepcion: aRecepcion(fila), refresco: null };
  }

  // Con `GOODREADS_DESACTIVADO` se sirve solo lo cacheado y no se consulta
  // nunca. Existe para la suite E2E: las llamadas salen del servidor dentro de
  // `load`, así que Playwright no las puede interceptar, y cualquier obra que
  // una prueba cree al vuelo —Rayuela, en flujos.spec.ts— haría que la suite
  // pegue a Goodreads de verdad. Se verificó que pasaba: quedaba una cuarta
  // fila en `goodreads_obra` que nadie había sembrado.
  const desactivado = opciones.desactivado ?? process.env.GOODREADS_DESACTIVADO === '1';
  if (desactivado) return { recepcion: null, refresco: null };

  return { recepcion: null, refresco: refrescarUnaVez(obraId, opciones) };
}
