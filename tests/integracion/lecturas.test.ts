import { describe, it, expect, beforeEach } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '../../src/lib/server/db';
import { localizacion, usuario, obra, edicion, lectura, nota } from '../../src/lib/server/db/schema';
import {
  marcarEstado, actualizarProgreso, ultimaLectura, valorar, misLecturas, conteoPorEstado
} from '../../src/lib/server/lecturas';
import { escribirNota, notasVisibles } from '../../src/lib/server/lecturas/notas';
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

describe('valoración', () => {
  beforeEach(limpiarTablas);

  it('la última lectura incluye las cerradas, que es lo que lecturaAbierta no ve', async () => {
    const { fede, ed } = await contexto();
    const terminada = await marcarEstado(fede.id, ed.id, 'terminado');
    const ultima = await ultimaLectura(fede.id, ed.id);
    expect(ultima?.id).toBe(terminada.id);
    expect(ultima?.fin).not.toBeNull();
  });

  it('valora un libro ya terminado', async () => {
    const { fede, ed } = await contexto();
    // El caso normal: se puntúa justo después de terminarlo, y terminarlo es
    // exactamente lo que cierra la lectura.
    await marcarEstado(fede.id, ed.id, 'terminado');
    const l = await valorar(fede.id, ed.id, 5);
    expect(l.valoracion).toBe(5);
  });

  it('rechaza valores fuera de 1 a 5 antes de llegar a la base', async () => {
    const { fede, ed } = await contexto();
    await marcarEstado(fede.id, ed.id, 'terminado');
    await expect(valorar(fede.id, ed.id, 0)).rejects.toThrow('La valoración va de 1 a 5.');
    await expect(valorar(fede.id, ed.id, 6)).rejects.toThrow('La valoración va de 1 a 5.');
    await expect(valorar(fede.id, ed.id, 3.5)).rejects.toThrow('La valoración va de 1 a 5.');
  });

  it('null quita la valoración', async () => {
    const { fede, ed } = await contexto();
    await marcarEstado(fede.id, ed.id, 'terminado');
    await valorar(fede.id, ed.id, 4);
    const l = await valorar(fede.id, ed.id, null);
    expect(l.valoracion).toBeNull();
  });

  it('se niega si no hay ninguna lectura que valorar', async () => {
    const { fede, ed } = await contexto();
    await expect(valorar(fede.id, ed.id, 4))
      .rejects.toThrow('Marcá primero tu estado de lectura para poder valorar.');
  });

  it('cada uno valora su propia lectura, no la del otro', async () => {
    const { fede, ana, ed } = await contexto();
    const deFede = await marcarEstado(fede.id, ed.id, 'terminado');
    const deAna = await marcarEstado(ana.id, ed.id, 'terminado');

    await valorar(fede.id, ed.id, 5);
    await valorar(ana.id, ed.id, 2);

    const [f] = await db.select().from(lectura).where(eq(lectura.id, deFede.id));
    const [a] = await db.select().from(lectura).where(eq(lectura.id, deAna.id));
    expect(f.valoracion).toBe(5);
    expect(a.valoracion).toBe(2);
  });

  it('una relectura se valora aparte y no pisa la vuelta anterior', async () => {
    const { fede, ed } = await contexto();
    const primera = await marcarEstado(fede.id, ed.id, 'terminado');
    await valorar(fede.id, ed.id, 3);

    const relectura = await marcarEstado(fede.id, ed.id, 'leyendo');
    await valorar(fede.id, ed.id, 5);

    const [vieja] = await db.select().from(lectura).where(eq(lectura.id, primera.id));
    const [nueva] = await db.select().from(lectura).where(eq(lectura.id, relectura.id));
    expect(vieja.valoracion).toBe(3);
    expect(nueva.valoracion).toBe(5);
  });
});

describe('misLecturas', () => {
  beforeEach(limpiarTablas);

  /** El contexto de arriba más una segunda edición, para probar el orden. */
  async function dosLibros() {
    const c = await contexto();
    const [o2] = await db.insert(obra)
      .values({ tituloCanonico: 'Rayuela', tituloNorm: 'rayuela' }).returning();
    const [ed2] = await db.insert(edicion).values({
      obraId: o2.id, titulo: 'Rayuela', tituloNorm: 'rayuela', idioma: 'spa'
    }).returning();
    return { ...c, ed2 };
  }

  it('devuelve solo los libros del estado pedido, y solo los del usuario', async () => {
    const { fede, ana, ed, ed2 } = await dosLibros();
    await marcarEstado(fede.id, ed.id, 'leyendo');
    await marcarEstado(fede.id, ed2.id, 'terminado');
    await marcarEstado(ana.id, ed.id, 'terminado');

    expect((await misLecturas(fede.id, 'leyendo')).map((l) => l.titulo)).toEqual(['Dune']);
    expect((await misLecturas(fede.id, 'terminado')).map((l) => l.titulo)).toEqual(['Rayuela']);
    // Es «mis lecturas»: lo que leyó Ana no aparece en la lista de Fede.
    expect((await misLecturas(ana.id, 'terminado')).map((l) => l.titulo)).toEqual(['Dune']);
  });

  it('cuenta un libro releído UNA vez, en el estado de la lectura más reciente', async () => {
    // `lectura` no tiene unicidad sobre (usuario, edición) a propósito: releer
    // es una lectura nueva. Sin quedarse con la última, un libro en relectura
    // saldría a la vez en «Leyendo» y en «Terminado».
    const { fede, ed } = await dosLibros();
    await marcarEstado(fede.id, ed.id, 'terminado');
    await marcarEstado(fede.id, ed.id, 'leyendo');   // relectura

    expect(await misLecturas(fede.id, 'terminado')).toEqual([]);
    expect((await misLecturas(fede.id, 'leyendo')).map((l) => l.titulo)).toEqual(['Dune']);
  });

  it('trae progreso y valoración de esa última lectura', async () => {
    const { fede, ed } = await dosLibros();
    const l = await marcarEstado(fede.id, ed.id, 'leyendo');
    await actualizarProgreso(l.id, fede.id, 42);

    const [fila] = await misLecturas(fede.id, 'leyendo');
    expect(fila.progresoPct).toBe(42);
    expect(fila.valoracion).toBeNull();
    // La misma forma que `ResultadoBusqueda`, para reusar la tarjeta.
    expect(fila).toHaveProperty('tienePortada');
    expect(fila).toHaveProperty('autores');
    expect(fila.obraId).toBeGreaterThan(0);
  });

  it('cuenta por estado sin contar dos veces un libro releído', async () => {
    const { fede, ed, ed2 } = await dosLibros();
    await marcarEstado(fede.id, ed.id, 'terminado');
    await marcarEstado(fede.id, ed.id, 'leyendo');
    await marcarEstado(fede.id, ed2.id, 'pendiente');

    expect(await conteoPorEstado(fede.id)).toEqual({
      leyendo: 1, pendiente: 1, terminado: 0, abandonado: 0
    });
  });

  it('devuelve los cuatro estados en cero para quien no leyó nada', async () => {
    // La pantalla dibuja los cuatro contadores siempre: si un estado faltara
    // del objeto, su contador saldría «undefined».
    const { ana } = await dosLibros();
    expect(await conteoPorEstado(ana.id)).toEqual({
      leyendo: 0, pendiente: 0, terminado: 0, abandonado: 0
    });
  });

  it('ordena por lectura más reciente primero', async () => {
    const { fede, ed, ed2 } = await dosLibros();
    await marcarEstado(fede.id, ed.id, 'pendiente');
    await marcarEstado(fede.id, ed2.id, 'pendiente');
    expect((await misLecturas(fede.id, 'pendiente')).map((l) => l.titulo))
      .toEqual(['Rayuela', 'Dune']);
  });
});
