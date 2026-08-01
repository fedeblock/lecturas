import { and, asc, eq, gt, isNotNull } from 'drizzle-orm';
import { db } from '../db';
import { edicion } from '../db/schema';
import { buscarBnePorIsbn } from './bne';
import { buscarGoogleBooksPorIsbn } from './google-books';
import { buscarWikidataPorIsbn } from './wikidata';
import { guardarPropuesta } from './propuestas';
import type { ResultadoFuenteBibliografica } from './tipos';

type BuscarFuente = (isbn: string) => Promise<ResultadoFuenteBibliografica | null>;

export type DependenciasProcesadorFuentes = {
  listarEdicionesConIsbn(despuesDe: number, limite: number): Promise<number[]>;
  enriquecer(edicionId: number): Promise<number>;
};

export type InformeFuentes = { ediciones: number; propuestas: number };

/** Consulta todas las fuentes: una caída no cancela los resultados de las demás. */
export async function consultarFuentesPorIsbn(isbn: string, proveedores: {
  bne?: BuscarFuente; google?: BuscarFuente; wikidata?: BuscarFuente;
} = {}): Promise<ResultadoFuenteBibliografica[]> {
  const busquedas = [
    (proveedores.bne ?? buscarBnePorIsbn)(isbn),
    (proveedores.google ?? buscarGoogleBooksPorIsbn)(isbn),
    (proveedores.wikidata ?? buscarWikidataPorIsbn)(isbn)
  ];
  const respuestas = await Promise.allSettled(busquedas);
  return respuestas.flatMap((respuesta) => respuesta.status === 'fulfilled' && respuesta.value ? [respuesta.value] : []);
}

export async function enriquecerEdicionConFuentes(edicionId: number) {
  const [fila] = await db.select({ isbn: edicion.isbn13 }).from(edicion).where(eq(edicion.id, edicionId)).limit(1);
  if (!fila?.isbn) return 0;
  const resultados = await consultarFuentesPorIsbn(fila.isbn);
  for (const resultado of resultados) await guardarPropuesta(edicionId, resultado);
  return resultados.length;
}

const dependenciasPredeterminadas: DependenciasProcesadorFuentes = {
  async listarEdicionesConIsbn(despuesDe, limite) {
    const filas = await db.select({ id: edicion.id }).from(edicion)
      .where(and(gt(edicion.id, despuesDe), isNotNull(edicion.isbn13)))
      .orderBy(asc(edicion.id))
      .limit(limite);
    return filas.map(({ id }) => id);
  },
  enriquecer: enriquecerEdicionConFuentes
};

/** Backfill controlado, keyset e idempotente: nunca modifica fichas canónicas. */
export function crearProcesadorFuentes(dependencias: DependenciasProcesadorFuentes) {
  return async function procesarFuentes(opciones: {
    tamanoPagina?: number;
    desdeEdicionId?: number;
  } = {}): Promise<InformeFuentes> {
    const { tamanoPagina = 25, desdeEdicionId = 0 } = opciones;
    if (!Number.isInteger(tamanoPagina) || tamanoPagina <= 0) {
      throw new RangeError('tamanoPagina debe ser un entero positivo.');
    }

    const informe: InformeFuentes = { ediciones: 0, propuestas: 0 };
    let ultimoId = desdeEdicionId;
    while (true) {
      const ids = await dependencias.listarEdicionesConIsbn(ultimoId, tamanoPagina);
      if (ids.length === 0) return informe;
      if (ids.some((id, indice) => id <= ultimoId || (indice > 0 && id <= ids[indice - 1]))) {
        throw new Error('Las ediciones con ISBN deben venir ordenadas por ID y avanzar el cursor.');
      }
      for (const edicionId of ids) {
        informe.ediciones++;
        informe.propuestas += await dependencias.enriquecer(edicionId);
      }
      ultimoId = ids.at(-1)!;
      if (ids.length < tamanoPagina) return informe;
    }
  };
}

const procesarConDependenciasPredeterminadas = crearProcesadorFuentes(dependenciasPredeterminadas);

export async function enriquecerEdicionesConIsbn(tamanoPagina = 25) {
  return procesarConDependenciasPredeterminadas({ tamanoPagina });
}
