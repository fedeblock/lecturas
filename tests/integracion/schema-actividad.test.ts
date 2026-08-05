import { describe, it, expect } from 'vitest';
import { sql } from 'drizzle-orm';
import { db } from '../../src/lib/server/db';

/**
 * Los índices del muro, comprobados por nombre contra `pg_indexes`.
 *
 * Es el mismo patrón que `schema-ejemplares.test.ts`: una migración que no se
 * aplicó, o que se aplicó a medias, se nota acá y no en una pantalla lenta seis
 * meses después.
 */
const ESPERADOS = [
  'ejemplar_actividad_idx',
  'ejemplar_baja_idx',
  'lectura_registro_idx',
  'lectura_inicio_idx',
  'lectura_fin_idx',
  'resena_actividad_idx',
  'lista_actividad_idx',
  'lista_item_actividad_idx',
  'nota_actividad_idx',
  'prestamo_desde_idx',
  'prestamo_hasta_idx',
  'recomendacion_actividad_idx'
];

describe('índices del muro de actividad', () => {
  it('están los doce', async () => {
    const filas = await db.execute(sql`
      select indexname from pg_indexes where schemaname = 'public'
    `);
    const hay = new Set(filas.map((f) => String(f.indexname)));
    expect(ESPERADOS.filter((n) => !hay.has(n))).toEqual([]);
  });
});
