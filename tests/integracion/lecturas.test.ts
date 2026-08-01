import { describe, it, expect, beforeEach } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '../../src/lib/server/db';
import { localizacion, usuario, obra, edicion, lectura, nota } from '../../src/lib/server/db/schema';
import {
  marcarEstado, releer, actualizarProgreso, ultimaLectura, valorar, misLecturas, conteoPorEstado,
  quitarEstado, fijarFin, actualizarProgresoPorPagina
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
    const relectura = await releer(fede.id, ed.id);

    const todas = await db.select().from(lectura).where(eq(lectura.usuarioId, fede.id));
    expect(todas).toHaveLength(2);
    expect(relectura.estado).toBe('leyendo');
  });

  /**
   * El duplicado, en rojo. Los tres botones son un SELECTOR de estado: apretarlos
   * corrige la lectura vigente. Cuando bifurcaban, corregir un «Terminado»
   * equivocado pasando por «Leyendo» dejaba dos filas «terminado» del mismo libro,
   * y «Terminado este año» lo contaba dos veces. Pasó dos veces en producción.
   */
  it('corregir terminado pasando por leyendo no duplica la lectura', async () => {
    const { fede, ed } = await contexto();
    const primera = await marcarEstado(fede.id, ed.id, 'terminado');
    expect(primera.progresoPct).toBe(100);

    // El progreso se suelta al reabrir: el 100 lo escribió `marcarEstado` al
    // cerrar, no lo leyó nadie. Si sobreviviera, la ficha diría «voy en la
    // página 350 de 350» y el lector pelearía contra un progreso no ganado.
    const corregida = await marcarEstado(fede.id, ed.id, 'leyendo');
    expect(corregida.id).toBe(primera.id);
    expect(corregida.fin).toBeNull();
    expect(corregida.progresoPct).toBe(0);

    const otraVez = await marcarEstado(fede.id, ed.id, 'terminado');
    expect(otraVez.id).toBe(primera.id);
    expect(otraVez.progresoPct).toBe(100);
    expect(await db.select().from(lectura)).toHaveLength(1);
  });

  it('un progreso ganado sobrevive a la corrección, el 100 automático no', async () => {
    const { fede, ed } = await contexto();
    const l = await marcarEstado(fede.id, ed.id, 'leyendo');
    await actualizarProgreso(l.id, fede.id, 42);
    await marcarEstado(fede.id, ed.id, 'abandonado');

    const abandonada = await ultimaLectura(fede.id, ed.id);
    expect(abandonada!.progresoPct).toBe(42);

    const reabierta = await marcarEstado(fede.id, ed.id, 'leyendo');
    expect(reabierta.progresoPct).toBe(42);
  });

  it('abandonar un libro terminado no lo deja abandonado al 100 %', async () => {
    // Quien llegó al final lo terminó: un abandono al 100 % es una contradicción,
    // y el 100 venía de `marcarEstado`, no de nadie.
    const { fede, ed } = await contexto();
    await marcarEstado(fede.id, ed.id, 'terminado');
    const abandonada = await marcarEstado(fede.id, ed.id, 'abandonado');
    expect(abandonada.progresoPct).toBe(0);
  });

  it('corregir a pendiente deja el libro como si no se hubiera empezado', async () => {
    const { fede, ed } = await contexto();
    const primera = await marcarEstado(fede.id, ed.id, 'terminado');
    const corregida = await marcarEstado(fede.id, ed.id, 'pendiente');

    expect(corregida.id).toBe(primera.id);
    expect(corregida.inicio).toBeNull();
    expect(corregida.fin).toBeNull();
    expect(corregida.progresoPct).toBe(0);
    expect(await db.select().from(lectura)).toHaveLength(1);
  });

  it('volver a marcar terminado no pisa la fecha corregida con fijarFin', async () => {
    // `marcarEstado` escribe la fecha de hoy al cerrar, que es falso muy a menudo:
    // se cargan libros leídos hace años. Una vez corregida, apretar el botón otra
    // vez no puede devolverla a hoy.
    const { fede, ed } = await contexto();
    await marcarEstado(fede.id, ed.id, 'terminado');
    const real = new Date('2019-03-14T12:00:00Z');
    await fijarFin(fede.id, ed.id, real);

    const otraVez = await marcarEstado(fede.id, ed.id, 'terminado');
    expect(otraVez.fin!.getTime()).toBe(real.getTime());
  });

  describe('releer', () => {
    it('empieza una vuelta nueva y deja la anterior intacta', async () => {
      const { fede, ed } = await contexto();
      const primera = await marcarEstado(fede.id, ed.id, 'terminado');
      const vuelta = await releer(fede.id, ed.id);

      expect(vuelta.id).not.toBe(primera.id);
      expect(vuelta.estado).toBe('leyendo');
      expect(vuelta.inicio).not.toBeNull();
      expect(vuelta.fin).toBeNull();
      expect(vuelta.progresoPct).toBe(0);

      const [vieja] = await db.select().from(lectura).where(eq(lectura.id, primera.id));
      expect(vieja.estado).toBe('terminado');
      expect(vieja.fin).not.toBeNull();
    });

    it('no se puede releer un libro que nunca se leyó', async () => {
      const { fede, ed } = await contexto();
      await expect(releer(fede.id, ed.id)).rejects.toThrow();
      expect(await db.select().from(lectura)).toHaveLength(0);
    });

    it('no se puede releer un libro que se está leyendo', async () => {
      const { fede, ed } = await contexto();
      await marcarEstado(fede.id, ed.id, 'leyendo');
      await expect(releer(fede.id, ed.id)).rejects.toThrow();
      expect(await db.select().from(lectura)).toHaveLength(1);
    });

    it('la base no deja dos lecturas abiertas de la misma edición', async () => {
      // `lectura_abierta_uq`: la garantía de que `lecturaAbierta` devuelve una sola.
      // Cierra la carrera del doble envío, que ninguna comprobación previa cubre.
      const { fede, ed } = await contexto();
      await marcarEstado(fede.id, ed.id, 'leyendo');
      await expect(
        db.insert(lectura).values({ usuarioId: fede.id, edicionId: ed.id, estado: 'leyendo' })
      ).rejects.toThrow();
    });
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
    // Ni la fecha se mueve: es la misma vuelta, y volver a apretar no la recierra.
    expect(segunda.fin!.getTime()).toBe(primera.fin!.getTime());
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
    const abierta = await releer(fede.id, ed.id);
    const n = await escribirNota(fede.id, ed.id, 'En la segunda vuelta.');
    expect(n.lecturaId).toBe(abierta.id);
  });

  it('anotar un libro terminado no lo reabre: la nota va a la lectura cerrada', async () => {
    // Antes abría una lectura nueva en estado «leyendo», así que anotar un libro
    // terminado lo desmarcaba solo — y era la segunda puerta al duplicado.
    // Anotar es recordar, no volver a empezar.
    const { fede, ed } = await contexto();
    const cerrada = await marcarEstado(fede.id, ed.id, 'terminado');
    const n = await escribirNota(fede.id, ed.id, 'Un recuerdo posterior.');

    expect(n.lecturaId).toBe(cerrada.id);
    expect(await db.select().from(lectura)).toHaveLength(1);
    const sigue = await ultimaLectura(fede.id, ed.id);
    expect(sigue!.estado).toBe('terminado');
    expect(sigue!.fin!.getTime()).toBe(cerrada.fin!.getTime());
  });

  it('sin ninguna lectura, anotar abre una en leyendo: no hay notas huérfanas', async () => {
    const { fede, ed } = await contexto();
    const n = await escribirNota(fede.id, ed.id, 'Empiezo apuntando.');

    const abierta = await ultimaLectura(fede.id, ed.id);
    expect(abierta!.estado).toBe('leyendo');
    expect(n.lecturaId).toBe(abierta!.id);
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

    const relectura = await releer(fede.id, ed.id);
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
    await releer(fede.id, ed.id);   // relectura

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
    await releer(fede.id, ed.id);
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

describe('quitar el estado de lectura', () => {
  beforeEach(limpiarTablas);

  /**
   * El defecto que esto arregla ocurrió en producción y con dos cuentas: sin apagado,
   * corregirse un «Terminado» equivocado obligaba a apretar otro estado, y eso
   * bifurcaba una relectura. Quedaron dos filas «terminado» del mismo libro para la
   * misma persona, «Terminado este año» lo contaba dos veces y la valoración se fue a
   * una de las dos.
   */
  it('el libro vuelve a no tener estado', async () => {
    const { fede: u, ed } = await contexto();
    await marcarEstado(u.id, ed.id, 'terminado');
    expect(await ultimaLectura(u.id, ed.id)).not.toBeNull();

    const perdido = await quitarEstado(u.id, ed.id);

    expect(perdido).toEqual({ valoracion: null, notas: 0 });
    expect(await ultimaLectura(u.id, ed.id)).toBeNull();
  });

  it('DICE qué se lleva: la valoración y las notas', async () => {
    // Se devuelve para que la pantalla lo avise ANTES. `nota.lectura_id` es `cascade`,
    // así que las notas se van con la lectura y eso no se puede deshacer.
    const { fede: u, ed } = await contexto();
    await marcarEstado(u.id, ed.id, 'terminado');
    await valorar(u.id, ed.id, 4);
    const mia = (await ultimaLectura(u.id, ed.id))!;
    await db.insert(nota).values({ lecturaId: mia.id, texto: 'Una nota', visibilidad: 'privada' });
    await db.insert(nota).values({ lecturaId: mia.id, texto: 'Otra', visibilidad: 'familia' });

    expect(await quitarEstado(u.id, ed.id)).toEqual({ valoracion: 4, notas: 2 });
    // Y se fueron de verdad, por la cascada.
    expect(await db.select().from(nota)).toHaveLength(0);
  });

  it('deshacer la última relectura deja la anterior como vigente', async () => {
    // Borra la ÚLTIMA, no todas: si hubo relecturas de verdad, deshacer la última es
    // exactamente lo que significa deshacer.
    const { fede: u, ed } = await contexto();
    await marcarEstado(u.id, ed.id, 'terminado');
    const primera = (await ultimaLectura(u.id, ed.id))!;
    await releer(u.id, ed.id);   // relectura: fila nueva
    const segunda = (await ultimaLectura(u.id, ed.id))!;
    expect(segunda.id).not.toBe(primera.id);

    await quitarEstado(u.id, ed.id);

    const queda = await ultimaLectura(u.id, ed.id);
    expect(queda?.id).toBe(primera.id);
    expect(queda?.estado).toBe('terminado');
  });

  it('sin estado, no hay nada que quitar', async () => {
    const { fede: u, ed } = await contexto();
    await expect(quitarEstado(u.id, ed.id)).rejects.toThrow(/ningún estado/);
  });

  it('no se puede quitar el estado de otra persona', async () => {
    const { fede: u, ana: otro, ed } = await contexto();
    await marcarEstado(u.id, ed.id, 'terminado');
    await expect(quitarEstado(otro.id, ed.id)).rejects.toThrow(/ningún estado/);
    expect(await ultimaLectura(u.id, ed.id)).not.toBeNull();
  });
});

describe('la fecha en que se terminó', () => {
  beforeEach(limpiarTablas);

  it('se puede corregir: se cargan libros leídos hace años', async () => {
    const { fede: u, ed } = await contexto();
    await marcarEstado(u.id, ed.id, 'terminado');
    const hace3anios = new Date();
    hace3anios.setFullYear(hace3anios.getFullYear() - 3);

    const tras = await fijarFin(u.id, ed.id, hace3anios);
    expect(tras.fin!.getFullYear()).toBe(hace3anios.getFullYear());
  });

  it('el inicio se corrige con ella si quedaría después del fin', async () => {
    // Pasa siempre que se pone una fecha vieja en un libro marcado hoy: `marcarEstado`
    // escribió inicio = hoy. Una lectura que empieza después de terminar es incoherente.
    const { fede: u, ed } = await contexto();
    await marcarEstado(u.id, ed.id, 'leyendo');
    await marcarEstado(u.id, ed.id, 'terminado');
    const viejo = new Date('2020-05-10T12:00:00');

    const tras = await fijarFin(u.id, ed.id, viejo);
    expect(tras.inicio!.getTime()).toBeLessThanOrEqual(tras.fin!.getTime());
  });

  it('el futuro se rechaza', async () => {
    const { fede: u, ed } = await contexto();
    await marcarEstado(u.id, ed.id, 'terminado');
    const manana = new Date(Date.now() + 2 * 86400000);
    await expect(fijarFin(u.id, ed.id, manana)).rejects.toThrow(/futuro/);
  });

  it('un libro que se está leyendo no tiene fin que corregir', async () => {
    const { fede: u, ed } = await contexto();
    await marcarEstado(u.id, ed.id, 'leyendo');
    await expect(fijarFin(u.id, ed.id, new Date())).rejects.toThrow(/no está terminado/);
  });
});

describe('el progreso por página', () => {
  beforeEach(limpiarTablas);

  it('convierte la página a porcentaje, que es lo que se guarda', async () => {
    const { fede: u, ed } = await contexto();
    await marcarEstado(u.id, ed.id, 'leyendo');
    const abierta = (await ultimaLectura(u.id, ed.id))!;

    expect(await actualizarProgresoPorPagina(abierta.id, u.id, 100, 400)).toBe(25);
    expect((await ultimaLectura(u.id, ed.id))!.progresoPct).toBe(25);
  });

  it('la página 1 no es 0 %, y la última es 100 exacto', async () => {
    const { fede: u, ed } = await contexto();
    await marcarEstado(u.id, ed.id, 'leyendo');
    const abierta = (await ultimaLectura(u.id, ed.id))!;

    // Quien empezó no está en cero, y quien llegó al final está al 100 sin depender
    // del redondeo.
    expect(await actualizarProgresoPorPagina(abierta.id, u.id, 1, 400)).toBe(1);
    expect(await actualizarProgresoPorPagina(abierta.id, u.id, 400, 400)).toBe(100);
    expect(await actualizarProgresoPorPagina(abierta.id, u.id, 0, 400)).toBe(0);
  });

  it('sin total de páginas no se puede convertir, y lo dice', async () => {
    const { fede: u, ed } = await contexto();
    await marcarEstado(u.id, ed.id, 'leyendo');
    const abierta = (await ultimaLectura(u.id, ed.id))!;
    await expect(actualizarProgresoPorPagina(abierta.id, u.id, 100, 0))
      .rejects.toThrow(/total de páginas/);
  });

  it('una página mayor que el total se rechaza con el número', async () => {
    const { fede: u, ed } = await contexto();
    await marcarEstado(u.id, ed.id, 'leyendo');
    const abierta = (await ultimaLectura(u.id, ed.id))!;
    await expect(actualizarProgresoPorPagina(abierta.id, u.id, 500, 400))
      .rejects.toThrow(/400 páginas/);
  });
});
