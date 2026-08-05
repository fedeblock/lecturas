import { describe, it, expect, beforeEach } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '../../src/lib/server/db';
import { localizacion, usuario, obra, edicion, lectura, nota } from '../../src/lib/server/db/schema';
import {
  marcarEstado, releer, actualizarProgreso, ultimaLectura, misLecturas, conteoPorEstado,
  quitarEstado, fijarFin, actualizarProgresoPorPagina, lecturasDeObra, borrarVuelta
} from '../../src/lib/server/lecturas';
import { puntuar } from '../../src/lib/server/social/resenas';
import type { Usuario } from '../../src/lib/server/auth/session';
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

    const corregida = await marcarEstado(fede.id, ed.id, 'leyendo');
    expect(corregida.id).toBe(primera.id);
    expect(corregida.fin).toBeNull();

    const otraVez = await marcarEstado(fede.id, ed.id, 'terminado');
    expect(otraVez.id).toBe(primera.id);
    expect(await db.select().from(lectura)).toHaveLength(1);

    // Este test comprobaba además que el progreso valía 100 al cerrar y 0 al
    // reabrir. Las dos cifras las escribía `marcarEstado`, y ya no las escribe:
    // el progreso lo mueven quienes lo miden. Lo que queda acá es lo que el
    // nombre promete —que no se duplica la fila— y el progreso tiene sus
    // propios casos abajo.
    expect(otraVez.progresoPct).toBe(0);
  });

  /**
   * El progreso NO lo escribe el estado, por ninguno de los tres caminos.
   *
   * Los tres destruían: a «pendiente» ponía 0 y borraba el inicio, a «terminado»
   * pisaba con 100, y volver de «terminado» a «leyendo» bajaba ese 100 a 0. El
   * viaje de ida y vuelta —apretar «Terminado» sin querer y corregirse— dejaba la
   * lectura en cero en vez de en el 42 % en que iba.
   */
  it('el progreso sobrevive a los tres cambios de estado', async () => {
    const { fede, ed } = await contexto();
    const l = await marcarEstado(fede.id, ed.id, 'leyendo');
    await actualizarProgreso(l.id, fede.id, 42);

    for (const estado of ['abandonado', 'leyendo', 'terminado', 'pendiente'] as const) {
      const tras = await marcarEstado(fede.id, ed.id, estado);
      expect(tras.progresoPct, `pasar a ${estado} pisó el progreso`).toBe(42);
    }
  });

  it('el viaje de ida y vuelta por terminado no borra el progreso', async () => {
    const { fede, ed } = await contexto();
    const l = await marcarEstado(fede.id, ed.id, 'leyendo');
    await actualizarProgreso(l.id, fede.id, 42);

    await marcarEstado(fede.id, ed.id, 'terminado');
    const vuelta = await marcarEstado(fede.id, ed.id, 'leyendo');
    expect(vuelta.progresoPct).toBe(42);
  });

  it('un libro terminado no se guarda al 100 %: eso lo dice la pantalla', async () => {
    const { fede, ed } = await contexto();
    const terminada = await marcarEstado(fede.id, ed.id, 'terminado');
    expect(terminada.progresoPct).toBe(0);
  });

  it('corregir a pendiente conserva el inicio y el progreso', async () => {
    // Borraba los dos. El inicio hacía más daño que el progreso: volver a
    // «Leyendo» lo estrenaba con la fecha de hoy, que es una mentira sobre
    // cuándo empezaste el libro.
    const { fede, ed } = await contexto();
    const primera = await marcarEstado(fede.id, ed.id, 'leyendo');
    await actualizarProgreso(primera.id, fede.id, 42);

    const corregida = await marcarEstado(fede.id, ed.id, 'pendiente');
    expect(corregida.id).toBe(primera.id);
    expect(corregida.inicio).not.toBeNull();
    expect(corregida.inicio!.getTime()).toBe(primera.inicio!.getTime());
    expect(corregida.fin).toBeNull();
    expect(corregida.progresoPct).toBe(42);
    expect(await db.select().from(lectura)).toHaveLength(1);
  });

  it('una lectura NUEVA marcada pendiente sí nace sin inicio', async () => {
    // No hay nada que conservar: nunca se empezó.
    const { fede, ed } = await contexto();
    const nueva = await marcarEstado(fede.id, ed.id, 'pendiente');
    expect(nueva.inicio).toBeNull();
    expect(nueva.progresoPct).toBe(0);
  });

  it('cada cambio de estado mueve `actualizada` y deja `creada` quieta', async () => {
    // Es lo que le da un renglón fechado al muro de actividad: sin esto, marcar
    // un libro como pendiente es un hecho sin ninguna fecha —`inicio` y `fin`
    // son las dos null— y no se puede contar.
    const { fede, ed } = await contexto();
    const primera = await marcarEstado(fede.id, ed.id, 'pendiente');

    const despues = await marcarEstado(fede.id, ed.id, 'leyendo');
    expect(despues.creada.getTime()).toBe(primera.creada.getTime());
    expect(despues.actualizada.getTime()).toBeGreaterThanOrEqual(primera.actualizada.getTime());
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

// Este bloque se llamaba «valoración» y probaba `valorar()`, que se fue con
// `lectura.valoracion` en la migración 0031 — el puntaje vive en `resena` y sus
// pruebas están en `resenas.test.ts`. Lo que queda es el caso de `ultimaLectura`
// que estaba acá dentro y no es de valoración.
describe('ultimaLectura', () => {
  beforeEach(limpiarTablas);

  it('incluye las cerradas, que es lo que lecturaAbierta no ve', async () => {
    const { fede, ed } = await contexto();
    const terminada = await marcarEstado(fede.id, ed.id, 'terminado');
    const ultima = await ultimaLectura(fede.id, ed.id);
    expect(ultima?.id).toBe(terminada.id);
    expect(ultima?.fin).not.toBeNull();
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

  it('trae el progreso de esa última lectura', async () => {
    const { fede, ed } = await dosLibros();
    const l = await marcarEstado(fede.id, ed.id, 'leyendo');
    await actualizarProgreso(l.id, fede.id, 42);

    const [fila] = await misLecturas(fede.id, 'leyendo');
    expect(fila.progresoPct).toBe(42);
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

    expect(perdido).toEqual({ notas: 0 });
    expect(await ultimaLectura(u.id, ed.id)).toBeNull();
  });

  it('DICE cuántas notas se lleva', async () => {
    // Se devuelve para que la pantalla lo avise ANTES. `nota.lectura_id` es `cascade`,
    // así que las notas se van con la lectura y eso no se puede deshacer. La
    // valoración ya NO viaja acá: vive en `resena`, colgada de la obra, y quitar
    // el estado de lectura no se la lleva.
    const { fede: u, ed } = await contexto();
    await marcarEstado(u.id, ed.id, 'terminado');
    const mia = (await ultimaLectura(u.id, ed.id))!;
    await db.insert(nota).values({ lecturaId: mia.id, texto: 'Una nota', visibilidad: 'privada' });
    await db.insert(nota).values({ lecturaId: mia.id, texto: 'Otra', visibilidad: 'familia' });

    expect(await quitarEstado(u.id, ed.id)).toEqual({ notas: 2 });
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

describe('lecturasDeObra', () => {
  beforeEach(limpiarTablas);

  /** La obra de `contexto()` con una SEGUNDA edición: es lo que hay que juntar. */
  async function dosEdiciones() {
    const c = await contexto();
    const [o] = await db.select().from(obra).limit(1);
    const [ing] = await db.insert(edicion).values({
      obraId: o.id, titulo: 'Dune', tituloNorm: 'dune', idioma: 'eng'
    }).returning();
    return { ...c, obraId: o.id, ing };
  }

  it('junta las vueltas de todas las ediciones de la obra', async () => {
    // La página es de la OBRA: que Ana lo leyera en inglés no la saca de la lista.
    const { fede, ana, ed, ing, obraId } = await dosEdiciones();
    await marcarEstado(fede.id, ed.id, 'terminado');
    await marcarEstado(ana.id, ing.id, 'terminado');

    const vueltas = await lecturasDeObra(obraId);
    expect(vueltas.map((v) => v.nombre).sort()).toEqual(['Ana', 'Fede']);
    expect(vueltas.find((v) => v.nombre === 'Ana')?.idioma).toBe('eng');
  });

  it('una línea por VUELTA: releer suma otra', async () => {
    const { fede, ed, obraId } = await dosEdiciones();
    await marcarEstado(fede.id, ed.id, 'terminado');
    await releer(fede.id, ed.id);

    const vueltas = await lecturasDeObra(obraId);
    expect(vueltas).toHaveLength(2);
    // La abierta primero: quién lo está leyendo AHORA es lo más vivo.
    expect(vueltas[0].fin).toBeNull();
    expect(vueltas[0].estado).toBe('leyendo');
    expect(vueltas[1].estado).toBe('terminado');
  });

  it('deja fuera las pendientes: no es haber leído nada', async () => {
    const { fede, ana, ed, obraId } = await dosEdiciones();
    await marcarEstado(fede.id, ed.id, 'pendiente');
    await marcarEstado(ana.id, ed.id, 'terminado');

    const vueltas = await lecturasDeObra(obraId);
    expect(vueltas.map((v) => v.nombre)).toEqual(['Ana']);
  });

  it('trae el puntaje de la reseña, y null cuando no reseñó', async () => {
    const { fede, ana, ed, obraId } = await dosEdiciones();
    await marcarEstado(fede.id, ed.id, 'terminado');
    await marcarEstado(ana.id, ed.id, 'terminado');
    await puntuar(fede as Usuario, { obraId, puntaje: 4 });

    const vueltas = await lecturasDeObra(obraId);
    expect(vueltas.find((v) => v.nombre === 'Fede')?.puntaje).toBe(4);
    expect(vueltas.find((v) => v.nombre === 'Ana')?.puntaje).toBeNull();
  });

  it('la reseña es de la OBRA: las dos vueltas de una persona muestran la misma', async () => {
    const { fede, ed, obraId } = await dosEdiciones();
    await marcarEstado(fede.id, ed.id, 'terminado');
    await releer(fede.id, ed.id);
    await puntuar(fede as Usuario, { obraId, puntaje: 5 });

    const vueltas = await lecturasDeObra(obraId);
    expect(vueltas.map((v) => v.puntaje)).toEqual([5, 5]);
  });

  it('no trae la contraseña de nadie', async () => {
    const { fede, ed, obraId } = await dosEdiciones();
    await marcarEstado(fede.id, ed.id, 'terminado');

    const [v] = await lecturasDeObra(obraId);
    expect(v).not.toHaveProperty('hashPassword');
  });

  it('cuenta las notas de cada vuelta: es lo que decide si la cruz avisa', async () => {
    const { fede, ed, obraId } = await dosEdiciones();
    await escribirNota(fede.id, ed.id, 'Una nota de la primera vuelta.');
    await marcarEstado(fede.id, ed.id, 'terminado');
    await releer(fede.id, ed.id);

    const vueltas = await lecturasDeObra(obraId);
    // La abierta es la relectura, sin notas; la cerrada lleva la que se escribió.
    expect(vueltas[0].notas).toBe(0);
    expect(vueltas[1].notas).toBe(1);
  });
});

describe('borrarVuelta', () => {
  beforeEach(limpiarTablas);

  it('borra UNA vuelta, y no siempre la última', async () => {
    // Es la diferencia con `quitarEstado`, que solo deshace lo recién hecho.
    const { fede, ed } = await contexto();
    const primera = await marcarEstado(fede.id, ed.id, 'terminado');
    const segunda = await releer(fede.id, ed.id);

    await borrarVuelta(fede.id, primera.id);

    const quedan = await db.select().from(lectura);
    expect(quedan.map((l) => l.id)).toEqual([segunda.id]);
  });

  it('devuelve cuántas notas se llevó, y se las lleva de verdad', async () => {
    const { fede, ed } = await contexto();
    await escribirNota(fede.id, ed.id, 'Una.');
    await escribirNota(fede.id, ed.id, 'Otra.');
    const mia = (await ultimaLectura(fede.id, ed.id))!;

    expect(await borrarVuelta(fede.id, mia.id)).toEqual({ notas: 2 });
    expect(await db.select().from(nota)).toHaveLength(0);
  });

  it('no borra la vuelta de otra persona', async () => {
    // La guarda importa de verdad acá: «Quién lo leyó» pone los ids de las
    // lecturas AJENAS en la misma página.
    const { fede, ana, ed } = await contexto();
    const deAna = await marcarEstado(ana.id, ed.id, 'terminado');

    await expect(borrarVuelta(fede.id, deAna.id)).rejects.toThrow('no es tuya');
    expect(await db.select().from(lectura)).toHaveLength(1);
  });
});
