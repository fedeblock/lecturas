import { describe, it, expect, beforeEach } from 'vitest';
import { sql } from 'drizzle-orm';
import { db } from '../../src/lib/server/db';
import { limpiarTablas } from '../ayudas/db';

describe('esquema de listas editables', () => {
  beforeEach(limpiarTablas);

  it('tiene el vocabulario de etiquetas de lista, separado del de Calibre', async () => {
    const filas = await db.execute(sql`
      select tablename from pg_tables
      where schemaname = 'public' and tablename in ('etiqueta_lista', 'lista_etiqueta', 'tag')
      order by 1
    `);
    expect(filas.map((f) => f.tablename)).toEqual(['etiqueta_lista', 'lista_etiqueta', 'tag']);
  });

  it('no deja dos etiquetas de lista con el mismo nombre normalizado', async () => {
    await db.execute(sql`insert into etiqueta_lista (nombre, nombre_norm) values ('Regalos', 'regalos')`);
    await expect(
      db.execute(sql`insert into etiqueta_lista (nombre, nombre_norm) values ('regalos', 'regalos')`)
    ).rejects.toThrow();
  });
});
