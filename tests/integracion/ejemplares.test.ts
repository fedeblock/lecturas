import { describe, it, expect, beforeEach } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '../../src/lib/server/db';
import { hogar, usuario, ubicacion, obra, edicion, ejemplar, prestamo } from '../../src/lib/server/db/schema';
import { moverEjemplar, asignarUbicacionEnBloque } from '../../src/lib/server/ejemplares/ubicaciones';
import { prestar, devolver, prestamosAbiertos } from '../../src/lib/server/ejemplares/prestamos';
import { limpiarTablas } from '../ayudas/db';

async function contexto() {
  const [casaF] = await db.insert(hogar).values({ nombre: 'Casa de Fede' }).returning();
  const [casaA] = await db.insert(hogar).values({ nombre: 'Casa de Ana' }).returning();
  const [fede] = await db.insert(usuario).values({
    nombre: 'Fede', email: 'f@e.com', hashPassword: 'x', hogarId: casaF.id
  }).returning();
  const [ana] = await db.insert(usuario).values({
    nombre: 'Ana', email: 'a@e.com', hashPassword: 'x', hogarId: casaA.id
  }).returning();
  const [admin] = await db.insert(usuario).values({
    nombre: 'Admin', email: 'ad@e.com', hashPassword: 'x', rol: 'admin', hogarId: casaF.id
  }).returning();
  const [living] = await db.insert(ubicacion).values({ hogarId: casaF.id, nombre: 'Living' }).returning();
  const [altillo] = await db.insert(ubicacion).values({ hogarId: casaF.id, nombre: 'Altillo' }).returning();
  const [o] = await db.insert(obra).values({ tituloCanonico: 'Dune', tituloNorm: 'dune' }).returning();
  const [ed] = await db.insert(edicion).values({
    obraId: o.id, titulo: 'Dune', tituloNorm: 'dune', idioma: 'spa'
  }).returning();
  const [ej] = await db.insert(ejemplar).values({
    edicionId: ed.id, propietarioId: fede.id, tipo: 'fisico', ubicacionId: living.id
  }).returning();
  return { fede, ana, admin, living, altillo, ed, ej };
}

describe('ubicaciones', () => {
  beforeEach(limpiarTablas);

  it('el propietario mueve su ejemplar', async () => {
    const { fede, altillo, ej } = await contexto();
    await moverEjemplar(fede, ej.id, altillo.id);
    const [tras] = await db.select().from(ejemplar).where(eq(ejemplar.id, ej.id));
    expect(tras.ubicacionId).toBe(altillo.id);
  });

  it('otro usuario NO puede mover un ejemplar ajeno', async () => {
    const { ana, altillo, ej } = await contexto();
    await expect(moverEjemplar(ana, ej.id, altillo.id)).rejects.toThrow();
  });

  it('un administrador sí puede', async () => {
    const { admin, altillo, ej } = await contexto();
    await expect(moverEjemplar(admin, ej.id, altillo.id)).resolves.toBeUndefined();
  });

  it('asigna ubicación en bloque solo a los ejemplares propios', async () => {
    const { fede, ana, altillo, ed } = await contexto();
    const [propio] = await db.insert(ejemplar).values({
      edicionId: ed.id, propietarioId: fede.id, tipo: 'fisico'
    }).returning();
    const [ajeno] = await db.insert(ejemplar).values({
      edicionId: ed.id, propietarioId: ana.id, tipo: 'fisico'
    }).returning();

    const movidos = await asignarUbicacionEnBloque(fede, [propio.id, ajeno.id], altillo.id);
    expect(movidos).toBe(1);

    const [sinTocar] = await db.select().from(ejemplar).where(eq(ejemplar.id, ajeno.id));
    expect(sinTocar.ubicacionId).toBeNull();
  });

  it('rechaza mover un ejemplar digital', async () => {
    const { fede, altillo, ed } = await contexto();
    const [digital] = await db.insert(ejemplar).values({
      edicionId: ed.id, propietarioId: fede.id, tipo: 'digital', calibreBookId: 1
    }).returning();
    await expect(moverEjemplar(fede, digital.id, altillo.id)).rejects.toThrow();
  });
});

describe('préstamos', () => {
  beforeEach(limpiarTablas);

  it('presta a un usuario y marca el ejemplar como prestado', async () => {
    const { fede, ana, ej } = await contexto();
    await prestar(fede, ej.id, { usuarioId: ana.id });
    const [tras] = await db.select().from(ejemplar).where(eq(ejemplar.id, ej.id));
    expect(tras.estado).toBe('prestado');
  });

  it('presta a alguien de fuera por nombre', async () => {
    const { fede, ej } = await contexto();
    const p = await prestar(fede, ej.id, { texto: 'Mi cuñado' });
    expect(p.aTexto).toBe('Mi cuñado');
    expect(p.aUsuarioId).toBeNull();
  });

  it('rechaza prestar sin destinatario', async () => {
    const { fede, ej } = await contexto();
    await expect(prestar(fede, ej.id, {})).rejects.toThrow();
  });

  it('rechaza prestar algo ya prestado', async () => {
    const { fede, ana, ej } = await contexto();
    await prestar(fede, ej.id, { usuarioId: ana.id });
    await expect(prestar(fede, ej.id, { texto: 'Otro' })).rejects.toThrow();
  });

  it('devolver cierra el préstamo sin borrar el historial', async () => {
    const { fede, ana, ej } = await contexto();
    await prestar(fede, ej.id, { usuarioId: ana.id });
    await devolver(fede, ej.id);

    const [tras] = await db.select().from(ejemplar).where(eq(ejemplar.id, ej.id));
    expect(tras.estado).toBe('disponible');

    const historial = await db.select().from(prestamo).where(eq(prestamo.ejemplarId, ej.id));
    expect(historial).toHaveLength(1);
    expect(historial[0].hasta).not.toBeNull();
  });

  it('devolver deja el ejemplar y el préstamo coherentes', async () => {
    const { fede, ana, ej } = await contexto();
    await prestar(fede, ej.id, { usuarioId: ana.id });
    await devolver(fede, ej.id);

    const [prestamoTras] = await db.select().from(prestamo).where(eq(prestamo.ejemplarId, ej.id));
    const [ejemplarTras] = await db.select().from(ejemplar).where(eq(ejemplar.id, ej.id));
    expect(prestamoTras.hasta).not.toBeNull();
    expect(ejemplarTras.estado).toBe('disponible');
  });

  it('permite prestar de nuevo tras la devolución y conserva ambos', async () => {
    const { fede, ana, ej } = await contexto();
    await prestar(fede, ej.id, { usuarioId: ana.id });
    await devolver(fede, ej.id);
    await prestar(fede, ej.id, { texto: 'Vecino' });
    expect(await db.select().from(prestamo)).toHaveLength(2);
  });

  it('lista los préstamos abiertos de toda la familia', async () => {
    const { fede, ana, ej } = await contexto();
    await prestar(fede, ej.id, { usuarioId: ana.id });
    const abiertos = await prestamosAbiertos();
    expect(abiertos).toHaveLength(1);
    expect(abiertos[0].titulo).toBe('Dune');
  });
});
