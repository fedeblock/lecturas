import { describe, it, expect, beforeEach } from 'vitest';
import { db } from '../../src/lib/server/db';
import { localizacion, usuario, obra, edicion, ejemplar } from '../../src/lib/server/db/schema';
import { resumenLectorPorEdicion, crearMarca } from '../../src/lib/server/lecturas/marcas';
import { limpiarTablas } from '../ayudas/db';

async function contexto() {
  const [casa] = await db.insert(localizacion).values({ nombre: 'Casa' }).returning();
  const [fede] = await db.insert(usuario).values({
    nombre: 'Fede', email: 'f@e.com', hashPassword: 'x', localizacionId: casa.id
  }).returning();
  const [ana] = await db.insert(usuario).values({
    nombre: 'Ana', email: 'a@e.com', hashPassword: 'x', localizacionId: casa.id
  }).returning();
  const [o] = await db.insert(obra).values({ tituloCanonico: 'Dune', tituloNorm: 'dune' }).returning();
  return { fede, ana, o };
}

async function edicionCon(
  obraId: number, propietarioId: number,
  formatos: { formato: string; bytes: number | null }[] | null,
  calibreBookId: number | null
) {
  const [ed] = await db.insert(edicion).values({
    obraId, titulo: 'Dune', tituloNorm: 'dune', idioma: 'spa'
  }).returning();
  const [ej] = await db.insert(ejemplar).values(
    formatos
      ? { edicionId: ed.id, propietarioId, tipo: 'digital' as const, calibreBookId, formatos }
      : { edicionId: ed.id, propietarioId, tipo: 'fisico' as const }
  ).returning();
  return { ed, ej };
}

describe('resumenLectorPorEdicion', () => {
  beforeEach(limpiarTablas);

  it('dice qué ejemplar abrir y cuántas marcas hay', async () => {
    const { fede, o } = await contexto();
    const { ed, ej } = await edicionCon(o.id, fede.id, [{ formato: 'EPUB', bytes: 100 }], 1);
    await crearMarca(fede.id, ed.id, 'EPUB', { tipo: 'marcapagina', cfi: 'a', fraccion: 1 });
    await crearMarca(fede.id, ed.id, 'EPUB', { tipo: 'subrayado', cfi: 'b', fraccion: 2, extracto: 'x' });

    const r = await resumenLectorPorEdicion(fede.id, [ed.id]);
    expect(r.get(ed.id)).toEqual({ ejemplarId: ej.id, formato: 'EPUB', marcas: 2 });
  });

  it('sin marcas devuelve cero, pero igual dice qué abrir', async () => {
    const { fede, o } = await contexto();
    const { ed, ej } = await edicionCon(o.id, fede.id, [{ formato: 'EPUB', bytes: 100 }], 1);

    expect(await resumenLectorPorEdicion(fede.id, [ed.id]).then((m) => m.get(ed.id)))
      .toEqual({ ejemplarId: ej.id, formato: 'EPUB', marcas: 0 });
  });

  it('una edición sin nada que el lector abra no aparece', async () => {
    const { fede, o } = await contexto();
    const soloPdf = await edicionCon(o.id, fede.id, [{ formato: 'PDF', bytes: 900 }], 1);
    const fisico = await edicionCon(o.id, fede.id, null, null);

    const r = await resumenLectorPorEdicion(fede.id, [soloPdf.ed.id, fisico.ed.id]);
    expect(r.size).toBe(0);
  });

  // El contador tiene que coincidir con lo que se ve al llegar al riel, y el
  // riel muestra las del formato que el lector abre.
  it('cuenta solo las del formato que se va a abrir', async () => {
    const { fede, o } = await contexto();
    const { ed } = await edicionCon(o.id, fede.id, [
      { formato: 'EPUB', bytes: 100 },
      { formato: 'MOBI', bytes: 200 }
    ], 1);
    await crearMarca(fede.id, ed.id, 'EPUB', { tipo: 'marcapagina', cfi: 'a', fraccion: 1 });
    await crearMarca(fede.id, ed.id, 'MOBI', { tipo: 'marcapagina', cfi: 'b', fraccion: 1 });
    await crearMarca(fede.id, ed.id, 'MOBI', { tipo: 'marcapagina', cfi: 'c', fraccion: 2 });

    const r = await resumenLectorPorEdicion(fede.id, [ed.id]);
    expect(r.get(ed.id)).toMatchObject({ formato: 'EPUB', marcas: 1 });
  });

  it('no cuenta las marcas de otra persona', async () => {
    const { fede, ana, o } = await contexto();
    const { ed } = await edicionCon(o.id, fede.id, [{ formato: 'EPUB', bytes: 100 }], 1);
    await crearMarca(ana.id, ed.id, 'EPUB', { tipo: 'marcapagina', cfi: 'a', fraccion: 1 });

    expect((await resumenLectorPorEdicion(fede.id, [ed.id])).get(ed.id)?.marcas).toBe(0);
    expect((await resumenLectorPorEdicion(ana.id, [ed.id])).get(ed.id)?.marcas).toBe(1);
  });

  it('con varios ejemplares legibles elige siempre el mismo', async () => {
    const { fede, o } = await contexto();
    const [ed] = await db.insert(edicion).values({
      obraId: o.id, titulo: 'Dune', tituloNorm: 'dune', idioma: 'spa'
    }).returning();
    const [primero] = await db.insert(ejemplar).values({
      edicionId: ed.id, propietarioId: fede.id, tipo: 'digital', calibreBookId: 1,
      formatos: [{ formato: 'EPUB', bytes: 1 }]
    }).returning();
    await db.insert(ejemplar).values({
      edicionId: ed.id, propietarioId: fede.id, tipo: 'digital', calibreBookId: 2,
      formatos: [{ formato: 'EPUB', bytes: 2 }]
    });

    // Dos veces seguidas, el mismo: la posición y las marcas se guardan por
    // formato, y una elección que cambiara sola desconcertaría.
    expect((await resumenLectorPorEdicion(fede.id, [ed.id])).get(ed.id)?.ejemplarId).toBe(primero.id);
    expect((await resumenLectorPorEdicion(fede.id, [ed.id])).get(ed.id)?.ejemplarId).toBe(primero.id);
  });

  it('sin ediciones no consulta nada y devuelve un mapa vacío', async () => {
    const { fede } = await contexto();
    expect((await resumenLectorPorEdicion(fede.id, [])).size).toBe(0);
  });
});
