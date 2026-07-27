import { describe, it, expect, beforeEach } from 'vitest';
import { sql } from 'drizzle-orm';
import { db } from '../../src/lib/server/db';
import { autor, serie, obra, obraAutor, edicion } from '../../src/lib/server/db/schema';
import { limpiarTablas } from '../ayudas/db';

describe('esquema del catálogo', () => {
  beforeEach(limpiarTablas);

  it('modela una obra con dos ediciones en idiomas distintos', async () => {
    const [herbert] = await db.insert(autor)
      .values({ nombre: 'Frank Herbert', nombreNorm: 'frank herbert' }).returning();
    const [saga] = await db.insert(serie)
      .values({ nombre: 'Dune', nombreNorm: 'dune' }).returning();
    const [dune] = await db.insert(obra).values({
      tituloCanonico: 'Dune', tituloNorm: 'dune', serieId: saga.id, serieNum: '1'
    }).returning();
    await db.insert(obraAutor).values({ obraId: dune.id, autorId: herbert.id, orden: 0 });

    const es = await db.insert(edicion).values({
      obraId: dune.id, titulo: 'Dune', tituloNorm: 'dune',
      idioma: 'spa', isbn13: '9788497596428', editorial: 'Debolsillo', anio: 2020
    }).returning();
    const en = await db.insert(edicion).values({
      obraId: dune.id, titulo: 'Dune', tituloNorm: 'dune', idioma: 'eng', isbn13: '9780441172719'
    }).returning();

    expect(es[0].obraId).toBe(dune.id);
    expect(en[0].obraId).toBe(dune.id);
    expect(es[0].idioma).not.toBe(en[0].idioma);
  });

  it('rechaza dos ediciones con el mismo ISBN-13', async () => {
    const [o] = await db.insert(obra).values({ tituloCanonico: 'X', tituloNorm: 'x' }).returning();
    const base = { obraId: o.id, titulo: 'X', tituloNorm: 'x', idioma: 'spa', isbn13: '9788497596428' };
    await db.insert(edicion).values(base);
    await expect(db.insert(edicion).values(base)).rejects.toThrow();
  });

  it('permite varias ediciones sin ISBN', async () => {
    const [o] = await db.insert(obra).values({ tituloCanonico: 'Y', tituloNorm: 'y' }).returning();
    const base = { obraId: o.id, titulo: 'Y', tituloNorm: 'y', idioma: 'spa', isbn13: null };
    await db.insert(edicion).values(base);
    await expect(db.insert(edicion).values(base)).resolves.toBeDefined();
  });

  it('mantiene el índice de texto en español al día', async () => {
    const [o] = await db.insert(obra).values({ tituloCanonico: 'Z', tituloNorm: 'z' }).returning();
    await db.insert(edicion).values({
      obraId: o.id, titulo: 'Cien años de soledad', tituloNorm: 'cien anos de soledad',
      idioma: 'spa', sinopsis: 'La historia de los Buendía en Macondo.'
    });
    const filas = await db.execute(sql`
      select titulo from edicion
      where busqueda @@ plainto_tsquery('spanish', 'macondo')
    `);
    expect(filas).toHaveLength(1);
  });
});
