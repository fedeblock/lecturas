import { describe, it, expect, beforeEach } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '../../src/lib/server/db';
import { localizacion, usuario, sitio, obra, edicion, ejemplar, prestamo } from '../../src/lib/server/db/schema';
import { limpiarTablas } from '../ayudas/db';

async function contexto() {
  const [casa] = await db.insert(localizacion).values({ nombre: 'Casa' }).returning();
  const [u] = await db.insert(usuario).values({
    nombre: 'Fede', email: 'f@e.com', hashPassword: 'x', localizacionId: casa.id
  }).returning();
  const [estante] = await db.insert(sitio).values({
    localizacionId: casa.id, nombre: 'Living, estante 3'
  }).returning();
  const [o] = await db.insert(obra).values({ tituloCanonico: 'Dune', tituloNorm: 'dune' }).returning();
  const [ed] = await db.insert(edicion).values({
    obraId: o.id, titulo: 'Dune', tituloNorm: 'dune', idioma: 'spa'
  }).returning();
  return { casa, u, estante, ed };
}

describe('esquema de ejemplares', () => {
  beforeEach(limpiarTablas);

  it('permite un ejemplar físico y uno digital de la misma edición', async () => {
    const { u, estante, ed } = await contexto();
    const [fisico] = await db.insert(ejemplar).values({
      edicionId: ed.id, propietarioId: u.id, tipo: 'fisico', sitioId: estante.id
    }).returning();
    const [digital] = await db.insert(ejemplar).values({
      edicionId: ed.id, propietarioId: u.id, tipo: 'digital',
      calibreBookId: 1234,
      formatos: [{ formato: 'EPUB', bytes: 1024 }, { formato: 'MOBI', bytes: 2048 }]
    }).returning();

    expect(fisico.sitioId).toBe(estante.id);
    expect(digital.calibreBookId).toBe(1234);
    expect(fisico.estado).toBe('disponible');
  });

  it('rechaza un ejemplar físico con calibreBookId', async () => {
    const { u, estante, ed } = await contexto();
    await expect(db.insert(ejemplar).values({
      edicionId: ed.id, propietarioId: u.id, tipo: 'fisico',
      sitioId: estante.id, calibreBookId: 99
    })).rejects.toThrow();
  });

  it('rechaza un ejemplar digital sin calibreBookId', async () => {
    const { u, ed } = await contexto();
    await expect(db.insert(ejemplar).values({
      edicionId: ed.id, propietarioId: u.id, tipo: 'digital'
    })).rejects.toThrow();
  });

  it('rechaza un ejemplar digital con sitio', async () => {
    const { u, estante, ed } = await contexto();
    await expect(db.insert(ejemplar).values({
      edicionId: ed.id, propietarioId: u.id, tipo: 'digital',
      calibreBookId: 5, sitioId: estante.id
    })).rejects.toThrow();
  });

  it('rechaza dos ejemplares digitales con el mismo libro de Calibre', async () => {
    const { u, ed } = await contexto();
    const base = { edicionId: ed.id, propietarioId: u.id, tipo: 'digital' as const, calibreBookId: 7 };
    await db.insert(ejemplar).values(base);
    await expect(db.insert(ejemplar).values(base)).rejects.toThrow();
  });

  it('rechaza un segundo préstamo abierto sobre el mismo ejemplar', async () => {
    const { u, estante, ed } = await contexto();
    const [ej] = await db.insert(ejemplar).values({
      edicionId: ed.id, propietarioId: u.id, tipo: 'fisico', sitioId: estante.id
    }).returning();

    await db.insert(prestamo).values({ ejemplarId: ej.id, aTexto: 'Ana', desde: new Date() });
    await expect(db.insert(prestamo).values({
      ejemplarId: ej.id, aTexto: 'Luis', desde: new Date()
    })).rejects.toThrow();
  });

  it('permite un préstamo nuevo tras cerrar el anterior', async () => {
    const { u, estante, ed } = await contexto();
    const [ej] = await db.insert(ejemplar).values({
      edicionId: ed.id, propietarioId: u.id, tipo: 'fisico', sitioId: estante.id
    }).returning();

    const [primero] = await db.insert(prestamo)
      .values({ ejemplarId: ej.id, aTexto: 'Ana', desde: new Date() }).returning();
    await db.update(prestamo).set({ hasta: new Date() }).where(eq(prestamo.id, primero.id));

    await expect(db.insert(prestamo).values({
      ejemplarId: ej.id, aTexto: 'Luis', desde: new Date()
    })).resolves.toBeDefined();

    // El histórico se conserva: dos filas, no una pisada.
    expect(await db.select().from(prestamo)).toHaveLength(2);
  });

  it('no deja borrar un ejemplar con préstamos en el historial', async () => {
    const { u, estante, ed } = await contexto();
    const [ej] = await db.insert(ejemplar).values({
      edicionId: ed.id, propietarioId: u.id, tipo: 'fisico', sitioId: estante.id
    }).returning();

    // Crear un préstamo y cerrarlo
    const [p] = await db.insert(prestamo)
      .values({ ejemplarId: ej.id, aTexto: 'Ana', desde: new Date() }).returning();
    await db.update(prestamo).set({ hasta: new Date() }).where(eq(prestamo.id, p.id));

    // Intentar borrar el ejemplar debe fallar por la restricción de clave foránea
    const err = await db.delete(ejemplar).where(eq(ejemplar.id, ej.id)).catch((e: any) => e);
    // Verificar que es un error de restricción de clave foránea (código 23503)
    expect(err.cause.code).toBe('23503');
  });

  it('rechaza un préstamo sin destinatario', async () => {
    const { u, estante, ed } = await contexto();
    const [ej] = await db.insert(ejemplar).values({
      edicionId: ed.id, propietarioId: u.id, tipo: 'fisico', sitioId: estante.id
    }).returning();

    const err = await db.insert(prestamo).values({ ejemplarId: ej.id, desde: new Date() }).catch((e: any) => e);
    // Verificar que es un error de restricción CHECK (código 23514)
    expect(err.cause.code).toBe('23514');
  });
});
