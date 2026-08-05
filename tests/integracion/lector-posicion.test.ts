import { describe, it, expect, beforeEach } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { db } from '../../src/lib/server/db';
import { localizacion, usuario, obra, edicion, lectura, posicionLectura } from '../../src/lib/server/db/schema';
import { posicionDe, guardarPosicion } from '../../src/lib/server/lecturas/posicion';
import { marcarEstado, ultimaLectura, actualizarProgreso } from '../../src/lib/server/lecturas';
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
  const [ed] = await db.insert(edicion).values({
    obraId: o.id, titulo: 'Dune', tituloNorm: 'dune', idioma: 'spa'
  }).returning();
  return { fede, ana, ed };
}

describe('posición de lectura', () => {
  beforeEach(limpiarTablas);

  it('guarda y devuelve dónde se quedó alguien', async () => {
    const { fede, ed } = await contexto();
    await guardarPosicion(fede.id, ed.id, 'EPUB', { cfi: 'epubcfi(/6/4!/4/2)', fraccion: 12 });

    expect(await posicionDe(fede.id, ed.id, 'EPUB'))
      .toEqual({ cfi: 'epubcfi(/6/4!/4/2)', fraccion: 12 });
  });

  it('sin posición guardada devuelve null, no una posición cero', async () => {
    const { fede, ed } = await contexto();
    expect(await posicionDe(fede.id, ed.id, 'EPUB')).toBeNull();
  });

  it('guardar dos veces actualiza la fila, no crea una segunda', async () => {
    const { fede, ed } = await contexto();
    await guardarPosicion(fede.id, ed.id, 'EPUB', { cfi: 'a', fraccion: 3 });
    await guardarPosicion(fede.id, ed.id, 'EPUB', { cfi: 'b', fraccion: 40 });

    const filas = await db.select().from(posicionLectura)
      .where(and(eq(posicionLectura.usuarioId, fede.id), eq(posicionLectura.edicionId, ed.id)));

    expect(filas).toHaveLength(1);
    expect(filas[0].cfi).toBe('b');
    expect(filas[0].fraccion).toBe(40);
  });

  // Un CFI de EPUB no significa nada dentro del MOBI del mismo libro.
  it('la posición es por formato: el EPUB y el MOBI no se pisan', async () => {
    const { fede, ed } = await contexto();
    await guardarPosicion(fede.id, ed.id, 'EPUB', { cfi: 'epub', fraccion: 10 });
    await guardarPosicion(fede.id, ed.id, 'MOBI', { cfi: 'mobi', fraccion: 80 });

    expect((await posicionDe(fede.id, ed.id, 'EPUB'))?.cfi).toBe('epub');
    expect((await posicionDe(fede.id, ed.id, 'MOBI'))?.cfi).toBe('mobi');
  });

  it('la posición de otra persona ni se lee ni se pisa', async () => {
    const { fede, ana, ed } = await contexto();
    await guardarPosicion(fede.id, ed.id, 'EPUB', { cfi: 'de fede', fraccion: 10 });
    await guardarPosicion(ana.id, ed.id, 'EPUB', { cfi: 'de ana', fraccion: 90 });

    expect((await posicionDe(fede.id, ed.id, 'EPUB'))?.cfi).toBe('de fede');
    expect((await posicionDe(ana.id, ed.id, 'EPUB'))?.cfi).toBe('de ana');
  });

  describe('lo que NO hace', () => {
    // Hojear no publica: es la decisión central del diseño.
    it('no crea ninguna lectura al guardar posición', async () => {
      const { fede, ed } = await contexto();
      await guardarPosicion(fede.id, ed.id, 'EPUB', { cfi: 'a', fraccion: 55 });

      expect(await db.select().from(lectura)).toHaveLength(0);
    });

    it('no toca el progreso de una lectura ya terminada', async () => {
      // El progreso se pone A MANO antes de cerrar, y no se apoya en que
      // `marcarEstado` escriba un 100 al terminar: ya no lo escribe, porque el
      // estado dejó de tocar el progreso. Lo que se comprueba sigue siendo lo
      // mismo —hojear un libro cerrado no le mueve el progreso— pero ahora con
      // una cifra que puso una persona, que es la que de verdad hay que proteger.
      const { fede, ed } = await contexto();
      const l = await marcarEstado(fede.id, ed.id, 'leyendo');
      await actualizarProgreso(l.id, fede.id, 88);
      await marcarEstado(fede.id, ed.id, 'terminado');

      await guardarPosicion(fede.id, ed.id, 'EPUB', { cfi: 'a', fraccion: 12 });

      expect((await ultimaLectura(fede.id, ed.id))?.progresoPct).toBe(88);
    });

    // 'pendiente' es "quiero leerlo", no "lo estoy leyendo".
    it('no toca el progreso de una lectura pendiente', async () => {
      const { fede, ed } = await contexto();
      await marcarEstado(fede.id, ed.id, 'pendiente');
      await guardarPosicion(fede.id, ed.id, 'EPUB', { cfi: 'a', fraccion: 33 });

      expect((await ultimaLectura(fede.id, ed.id))?.progresoPct).toBe(0);
    });
  });

  it('sí mueve el progreso cuando hay una lectura abierta en «leyendo»', async () => {
    const { fede, ed } = await contexto();
    await marcarEstado(fede.id, ed.id, 'leyendo');
    await guardarPosicion(fede.id, ed.id, 'EPUB', { cfi: 'a', fraccion: 42 });

    expect((await ultimaLectura(fede.id, ed.id))?.progresoPct).toBe(42);
  });

  it('el progreso de la lectura es el de quien lee, no el de la otra persona', async () => {
    const { fede, ana, ed } = await contexto();
    await marcarEstado(fede.id, ed.id, 'leyendo');
    await guardarPosicion(ana.id, ed.id, 'EPUB', { cfi: 'a', fraccion: 77 });

    expect((await ultimaLectura(fede.id, ed.id))?.progresoPct).toBe(0);
  });

  describe('validación', () => {
    it('rechaza una fracción fuera de 0-100 o fraccionaria', async () => {
      const { fede, ed } = await contexto();
      await expect(guardarPosicion(fede.id, ed.id, 'EPUB', { cfi: 'a', fraccion: 101 }))
        .rejects.toThrow();
      await expect(guardarPosicion(fede.id, ed.id, 'EPUB', { cfi: 'a', fraccion: -1 }))
        .rejects.toThrow();
      await expect(guardarPosicion(fede.id, ed.id, 'EPUB', { cfi: 'a', fraccion: 1.5 }))
        .rejects.toThrow();
    });

    it('rechaza un CFI vacío o desmedido', async () => {
      const { fede, ed } = await contexto();
      await expect(guardarPosicion(fede.id, ed.id, 'EPUB', { cfi: '', fraccion: 0 }))
        .rejects.toThrow();
      await expect(guardarPosicion(fede.id, ed.id, 'EPUB', { cfi: 'x'.repeat(1001), fraccion: 0 }))
        .rejects.toThrow();
    });

    it('rechaza un formato que el lector no abre', async () => {
      const { fede, ed } = await contexto();
      await expect(guardarPosicion(fede.id, ed.id, 'PDF', { cfi: 'a', fraccion: 0 }))
        .rejects.toThrow();
    });
  });
});
