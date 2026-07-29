import { beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '../../src/lib/server/db';
import { edicion, goodreadsObra, obra } from '../../src/lib/server/db/schema';
import { limpiarTablas } from '../ayudas/db';

async function obraConEdicion() {
  const [o] = await db.insert(obra)
    .values({ tituloCanonico: 'Conde Cero', tituloNorm: 'conde cero' }).returning();
  const [e] = await db.insert(edicion).values({
    obraId: o.id, titulo: 'Conde Cero', tituloNorm: 'conde cero', idioma: 'spa'
  }).returning();
  return { obraId: o.id, edicionId: e.id };
}

describe('esquema de goodreads_obra', () => {
  beforeEach(limpiarTablas);

  it('guarda una fila completa de recepción y la lee de vuelta', async () => {
    const { obraId, edicionId } = await obraConEdicion();

    await db.insert(goodreadsObra).values({
      obraId, edicionId,
      legacyId: '634003', workId: '1000030', via: 'isbn', estado: 'ok',
      valoracion: 4.02, valoraciones: 61428, resenas: 1520,
      descripcion: 'Una novela del Sprawl.',
      generos: ['Science Fiction', 'Cyberpunk'],
      serieTitulo: 'Sprawl', seriePosicion: '2', paginas: 256
    });

    const [fila] = await db.select().from(goodreadsObra)
      .where(eq(goodreadsObra.obraId, obraId)).limit(1);

    expect(fila.legacyId).toBe('634003');
    expect(fila.via).toBe('isbn');
    expect(fila.valoracion).toBeCloseTo(4.02, 2);
    expect(fila.generos).toEqual(['Science Fiction', 'Cyberpunk']);
    expect(fila.serieTitulo).toBe('Sprawl');
    // Los contadores arrancan en cero y la próxima consulta es inmediata:
    // una fila recién insertada por el emparejamiento no está "reintentando".
    expect(fila.intentos).toBe(0);
    expect(fila.consultado).toBeInstanceOf(Date);
  });

  it('acepta valoracion null, que es lo que significa "cero valoraciones"', async () => {
    const { obraId, edicionId } = await obraConEdicion();

    await db.insert(goodreadsObra).values({
      obraId, edicionId, legacyId: '107770288', via: 'isbn', estado: 'ok',
      valoracion: null, valoraciones: 0, generos: []
    });

    const [fila] = await db.select().from(goodreadsObra)
      .where(eq(goodreadsObra.obraId, obraId)).limit(1);
    expect(fila.valoracion).toBeNull();
    expect(fila.valoraciones).toBe(0);
  });

  it('una sola fila por obra', async () => {
    const { obraId, edicionId } = await obraConEdicion();
    await db.insert(goodreadsObra)
      .values({ obraId, edicionId, legacyId: '1', via: 'isbn', estado: 'ok' });

    await expect(db.insert(goodreadsObra)
      .values({ obraId, edicionId, legacyId: '2', via: 'isbn', estado: 'ok' })
    ).rejects.toThrow();
  });

  it('borrar la obra borra su recepción en cascada', async () => {
    const { obraId, edicionId } = await obraConEdicion();
    await db.insert(goodreadsObra)
      .values({ obraId, edicionId, legacyId: '1', via: 'isbn', estado: 'ok' });

    await db.delete(obra).where(eq(obra.id, obraId));

    const filas = await db.select().from(goodreadsObra);
    expect(filas).toHaveLength(0);
  });

  it('una edición guarda asin y goodreadsId', async () => {
    const { edicionId } = await obraConEdicion();
    await db.update(edicion)
      .set({ asin: 'B009UXLBB0', goodreadsId: '19453357' })
      .where(eq(edicion.id, edicionId));

    const [e] = await db.select().from(edicion).where(eq(edicion.id, edicionId)).limit(1);
    expect(e.asin).toBe('B009UXLBB0');
    expect(e.goodreadsId).toBe('19453357');
  });
});
