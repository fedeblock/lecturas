import { describe, it, expect, beforeEach } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '../../src/lib/server/db';
import { hogar, usuario, obra, edicion, lectura, nota } from '../../src/lib/server/db/schema';
import { marcarEstado, actualizarProgreso } from '../../src/lib/server/lecturas';
import { escribirNota, notasVisibles } from '../../src/lib/server/lecturas/notas';
import { limpiarTablas } from '../ayudas/db';

async function contexto() {
  const [casa] = await db.insert(hogar).values({ nombre: 'Casa' }).returning();
  const [fede] = await db.insert(usuario).values({
    nombre: 'Fede', email: 'f@e.com', hashPassword: 'x', hogarId: casa.id
  }).returning();
  const [ana] = await db.insert(usuario).values({
    nombre: 'Ana', email: 'a@e.com', hashPassword: 'x', hogarId: casa.id
  }).returning();
  const [o] = await db.insert(obra).values({ tituloCanonico: 'Dune', tituloNorm: 'dune' }).returning();
  const [ed] = await db.insert(edicion).values({
    obraId: o.id, titulo: 'Dune', tituloNorm: 'dune', idioma: 'spa'
  }).returning();
  return { fede, ana, ed };
}

describe('lecturas', () => {
  beforeEach(limpiarTablas);

  it('crea la lectura al marcar un estado y la reutiliza al cambiarlo', async () => {
    const { fede, ed } = await contexto();
    const primera = await marcarEstado(fede.id, ed.id, 'leyendo');
    const segunda = await marcarEstado(fede.id, ed.id, 'terminado');

    expect(segunda.id).toBe(primera.id);
    expect(segunda.estado).toBe('terminado');
    expect(segunda.fin).not.toBeNull();
    expect(await db.select().from(lectura)).toHaveLength(1);
  });

  it('registra el inicio al pasar a leyendo', async () => {
    const { fede, ed } = await contexto();
    const l = await marcarEstado(fede.id, ed.id, 'leyendo');
    expect(l.inicio).not.toBeNull();
  });

  it('permite una relectura después de terminar', async () => {
    const { fede, ed } = await contexto();
    await marcarEstado(fede.id, ed.id, 'terminado');
    const relectura = await marcarEstado(fede.id, ed.id, 'leyendo');

    const todas = await db.select().from(lectura).where(eq(lectura.usuarioId, fede.id));
    expect(todas).toHaveLength(2);
    expect(relectura.estado).toBe('leyendo');
  });

  it('dos personas leen la misma edición sin pisarse', async () => {
    const { fede, ana, ed } = await contexto();
    await marcarEstado(fede.id, ed.id, 'terminado');
    await marcarEstado(ana.id, ed.id, 'leyendo');
    expect(await db.select().from(lectura)).toHaveLength(2);
  });

  it('rechaza un progreso fuera de rango', async () => {
    const { fede, ed } = await contexto();
    const l = await marcarEstado(fede.id, ed.id, 'leyendo');
    await expect(actualizarProgreso(l.id, fede.id, 150)).rejects.toThrow();
  });

  it('no deja actualizar el progreso de la lectura de otro', async () => {
    const { fede, ana, ed } = await contexto();
    const l = await marcarEstado(fede.id, ed.id, 'leyendo');
    await expect(actualizarProgreso(l.id, ana.id, 50)).rejects.toThrow();
  });

  it('una lectura cerrada siempre tiene inicio, aunque nunca pasara por leyendo', async () => {
    const { fede, ed } = await contexto();
    await marcarEstado(fede.id, ed.id, 'pendiente');
    const l = await marcarEstado(fede.id, ed.id, 'terminado');
    expect(l.inicio).not.toBeNull();
    expect(l.fin).not.toBeNull();
  });

  it('marcar terminado dos veces no crea una lectura fantasma', async () => {
    const { fede, ed } = await contexto();
    const primera = await marcarEstado(fede.id, ed.id, 'terminado');
    const segunda = await marcarEstado(fede.id, ed.id, 'terminado');

    expect(segunda.id).toBe(primera.id);
    expect(await db.select().from(lectura)).toHaveLength(1);
  });

  it('no deja borrar una edición con lecturas', async () => {
    const { fede, ed } = await contexto();
    await marcarEstado(fede.id, ed.id, 'leyendo');

    try {
      await db.delete(edicion).where(eq(edicion.id, ed.id));
      expect.fail('Debería haber rechazado la eliminación');
    } catch (err: unknown) {
      const error = err as any;
      expect(error.cause?.code).toBe('23503');
    }
  });

  it('pasar de pendiente a leyendo registra el inicio', async () => {
    const { fede, ed } = await contexto();
    await marcarEstado(fede.id, ed.id, 'pendiente');
    const l = await marcarEstado(fede.id, ed.id, 'leyendo');

    expect(l.inicio).not.toBeNull();
    expect(l.fin).toBeNull();
    expect(await db.select().from(lectura)).toHaveLength(1);
  });
});

describe('notas', () => {
  beforeEach(limpiarTablas);

  it('crea la lectura implícitamente al anotar un libro sin empezar', async () => {
    const { fede, ed } = await contexto();
    await escribirNota(fede.id, ed.id, 'Buen arranque.');
    const lecturas = await db.select().from(lectura);
    expect(lecturas).toHaveLength(1);
    expect(lecturas[0].estado).toBe('leyendo');
  });

  it('es privada por defecto', async () => {
    const { fede, ed } = await contexto();
    const n = await escribirNota(fede.id, ed.id, 'Privada.');
    expect(n.visibilidad).toBe('privada');
  });

  it('oculta las notas privadas al resto y muestra las familiares', async () => {
    const { fede, ana, ed } = await contexto();
    await escribirNota(fede.id, ed.id, 'Solo para mí.');
    await escribirNota(fede.id, ed.id, 'Para todos.', { visibilidad: 'familia' });

    const propias = await notasVisibles(ed.id, fede.id);
    const ajenas = await notasVisibles(ed.id, ana.id);

    expect(propias).toHaveLength(2);
    expect(ajenas).toHaveLength(1);
    expect(ajenas[0].texto).toBe('Para todos.');
  });

  it('manda la nota a la relectura abierta, no a la cerrada', async () => {
    const { fede, ed } = await contexto();
    await marcarEstado(fede.id, ed.id, 'terminado');
    const abierta = await marcarEstado(fede.id, ed.id, 'leyendo');
    const n = await escribirNota(fede.id, ed.id, 'En la segunda vuelta.');
    expect(n.lecturaId).toBe(abierta.id);
  });

  it('abre una lectura nueva si todas las anteriores están cerradas', async () => {
    const { fede, ed } = await contexto();
    const cerrada = await marcarEstado(fede.id, ed.id, 'terminado');
    const n = await escribirNota(fede.id, ed.id, 'Un recuerdo posterior.');
    expect(n.lecturaId).not.toBe(cerrada.id);
    expect(await db.select().from(lectura)).toHaveLength(2);
  });
});
