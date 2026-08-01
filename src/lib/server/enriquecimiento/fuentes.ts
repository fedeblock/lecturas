import { eq, isNotNull } from 'drizzle-orm';
import { db } from '../db';
import { edicion } from '../db/schema';
import { buscarBnePorIsbn } from './bne';
import { buscarGoogleBooksPorIsbn } from './google-books';
import { buscarWikidataPorIsbn } from './wikidata';
import { guardarPropuesta } from './propuestas';
import type { ResultadoFuenteBibliografica } from './tipos';

type BuscarFuente = (isbn: string) => Promise<ResultadoFuenteBibliografica | null>;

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

/** Backfill controlado: se puede ejecutar repetidamente sin modificar fichas. */
export async function enriquecerEdicionesConIsbn(limite = 25) {
  const filas = await db.select({ id: edicion.id }).from(edicion).where(isNotNull(edicion.isbn13)).limit(limite);
  let propuestas = 0;
  for (const fila of filas) propuestas += await enriquecerEdicionConFuentes(fila.id);
  return { ediciones: filas.length, propuestas };
}
