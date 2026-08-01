import { describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { db } from '../../src/lib/server/db';

describe('esquema semántico aditivo', () => {
  it('guarda varios fragmentos semánticos por edición y espacio vectorial', async () => {
    const columnas = await db.execute(sql`
      select column_name
      from information_schema.columns
      where table_name = 'fragmento_semantico'
      order by ordinal_position
    `);

    expect(columnas.map((fila) => fila.column_name)).toEqual([
      'id', 'edicion_id', 'tipo', 'indice', 'idioma', 'texto', 'huella',
      'espacio', 'modelo_generacion', 'embedding', 'actualizado'
    ]);
  });
});
