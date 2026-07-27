import { describe, it, expect } from 'vitest';
import { sql } from 'drizzle-orm';
import { db } from '../../src/lib/server/db';

describe('conexión a la base de datos', () => {
  it('responde a una consulta trivial', async () => {
    const filas = await db.execute(sql`select 1 as uno`);
    expect(filas[0].uno).toBe(1);
  });

  it('tiene disponibles las extensiones pg_trgm y unaccent', async () => {
    const filas = await db.execute(
      sql`select extname from pg_extension where extname in ('pg_trgm', 'unaccent') order by extname`
    );
    expect(filas.map((f) => f.extname)).toEqual(['pg_trgm', 'unaccent']);
  });
});
