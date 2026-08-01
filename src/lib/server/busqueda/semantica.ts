import { sql } from 'drizzle-orm';
import { db } from '../db';
import type { TipoFragmento } from './fragmentos-semanticos';
import type { ClienteEmbeddings } from './openrouter-embeddings';

export type CoincidenciaSemantica = {
  edicionId: number;
  tipo: TipoFragmento;
  extracto: string;
  distancia: number;
};

function literalVector(vector: number[]): string {
  if (vector.length !== 1024 || vector.some((n) => !Number.isFinite(n))) {
    throw new Error('El embedding de consulta no tiene 1024 números finitos.');
  }
  return `[${vector.join(',')}]`;
}

/** Recupera el mejor fragmento de cada edición dentro del espacio del cliente. */
export async function buscarSemantica(
  consulta: string,
  cliente: ClienteEmbeddings
): Promise<CoincidenciaSemantica[]> {
  if (!consulta.trim()) return [];
  const [embedding] = await cliente.embed([consulta], 'search_query');
  const vector = literalVector(embedding);
  const filas = await db.execute(sql`
    with candidatos as (
      select
        f.edicion_id,
        f.tipo,
        f.texto,
        f.embedding <=> ${vector}::vector as distancia,
        row_number() over (
          partition by f.edicion_id
          order by f.embedding <=> ${vector}::vector, f.id
        ) as posicion
      from fragmento_semantico f
      where f.espacio = ${cliente.espacio}
    )
    select
      edicion_id as "edicionId",
      tipo,
      texto,
      distancia
    from candidatos
    where posicion = 1
    order by distancia, edicion_id
    limit 50
  `);
  return filas.map((fila) => ({
    edicionId: Number(fila.edicionId),
    tipo: String(fila.tipo) as TipoFragmento,
    extracto: String(fila.texto),
    distancia: Number(fila.distancia)
  }));
}
