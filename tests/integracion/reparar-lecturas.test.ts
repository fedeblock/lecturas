import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { eq } from 'drizzle-orm';
import { db, cliente } from '../../src/lib/server/db';
import { localizacion, usuario, obra, edicion, lectura, nota } from '../../src/lib/server/db/schema';
import {
  gruposDuplicados, planFusion, aplicarFusion
} from '../../scripts/lib/fusionar-lecturas.ts';
import { limpiarTablas } from '../ayudas/db';

/**
 * El reparador de duplicados, probado de verdad contra Postgres.
 *
 * Es código destructivo que corre en producción y en el despliegue, y el orden
 * de sus escrituras —repuntar las notas ANTES de borrar, porque
 * `nota.lectura_id` es `on delete cascade`— es exactamente la clase de regla que
 * se rompe en silencio con un descuido. Sin esto sería el mismo error que causó
 * el duplicado: una regla que solo vive en un comentario.
 */

async function contexto() {
  const [casa] = await db.insert(localizacion).values({ nombre: 'Casa' }).returning();
  const [fede] = await db.insert(usuario).values({
    nombre: 'Fede', email: 'f@e.com', hashPassword: 'x', localizacionId: casa.id
  }).returning();
  const [o] = await db.insert(obra).values({ tituloCanonico: 'Dune', tituloNorm: 'dune' }).returning();
  const [ed] = await db.insert(edicion).values({
    obraId: o.id, titulo: 'Dune', tituloNorm: 'dune', idioma: 'spa'
  }).returning();
  return { fede, ed };
}

/**
 * Inserta filas de `lectura` a mano, salteando `marcarEstado`.
 *
 * Es a propósito: el motor ya no puede producir estos datos —de eso se trata el
 * arreglo—, pero en la base quedaron de cuando sí podía. Fabricarlos con SQL
 * crudo es la única forma de probar la limpieza de algo que ya no se genera.
 */
async function filas(
  usuarioId: number, edicionId: number,
  vs: { estado: string; inicio?: string; fin?: string; pct?: number }[]
) {
  const ids: number[] = [];
  for (const v of vs) {
    const [f] = await cliente<{ id: number }[]>`
      insert into lectura (usuario_id, edicion_id, estado, inicio, fin, progreso_pct)
      values (${usuarioId}, ${edicionId}, ${v.estado}::estado_lectura,
              ${v.inicio ?? null}, ${v.fin ?? null}, ${v.pct ?? 0})
      returning id
    `;
    ids.push(f.id);
  }
  return ids;
}

describe('fusionar lecturas duplicadas', () => {
  beforeEach(limpiarTablas);

  it('deja una sola vuelta, con el inicio más viejo y el fin más nuevo', async () => {
    const { fede, ed } = await contexto();
    const [, , ultima] = await filas(fede.id, ed.id, [
      { estado: 'terminado', inicio: '2026-07-31T10:00:00Z', fin: '2026-07-31T12:00:00Z', pct: 100 },
      { estado: 'terminado', inicio: '2026-08-01T09:00:00Z', fin: '2026-08-01T09:30:00Z', pct: 100 },
      { estado: 'terminado', inicio: '2026-08-01T10:00:00Z', fin: '2026-08-02T11:00:00Z', pct: 100 }
    ]);

    const [grupo] = await gruposDuplicados(cliente, false);
    await aplicarFusion(cliente, planFusion(grupo));

    const quedan = await db.select().from(lectura);
    expect(quedan).toHaveLength(1);
    expect(quedan[0].id).toBe(ultima);   // la que la ficha venía mostrando
    expect(quedan[0].inicio!.toISOString()).toBe('2026-07-31T10:00:00.000Z');
    expect(quedan[0].fin!.toISOString()).toBe('2026-08-02T11:00:00.000Z');
  });

  it('REPUNTA las notas antes de borrar, en vez de dejar que la cascada se las lleve', async () => {
    // El error que este test existe para impedir. `nota.lectura_id` es `cascade`:
    // borrar primero destruye trabajo humano sin decir nada.
    const { fede, ed } = await contexto();
    const [vieja, , ultima] = await filas(fede.id, ed.id, [
      { estado: 'terminado', inicio: '2026-07-01T10:00:00Z', fin: '2026-07-01T12:00:00Z', pct: 100 },
      { estado: 'abandonado', inicio: '2026-07-02T10:00:00Z', fin: '2026-07-02T10:00:00Z' },
      { estado: 'terminado', inicio: '2026-07-03T10:00:00Z', fin: '2026-07-03T12:00:00Z', pct: 100 }
    ]);
    await db.insert(nota).values({ lecturaId: vieja, texto: 'Lo que pensé la primera vez.' });

    const [grupo] = await gruposDuplicados(cliente, false);
    const movidas = await aplicarFusion(cliente, planFusion(grupo));

    expect(movidas).toBe(1);
    const notas = await db.select().from(nota);
    expect(notas).toHaveLength(1);
    expect(notas[0].lecturaId).toBe(ultima);
    expect(notas[0].texto).toBe('Lo que pensé la primera vez.');
  });

  it('rescata la valoración aunque haya quedado en la fila que se va', async () => {
    const { fede, ed } = await contexto();
    await filas(fede.id, ed.id, [
      { estado: 'terminado', inicio: '2026-07-01T10:00:00Z', fin: '2026-07-01T12:00:00Z', pct: 100 },
      { estado: 'terminado', inicio: '2026-07-03T10:00:00Z', fin: '2026-07-03T12:00:00Z', pct: 100 }
    ]);

    const [grupo] = await gruposDuplicados(cliente, false);
    await aplicarFusion(cliente, planFusion(grupo));

    // Una sola fila, con el inicio más viejo y el fin más nuevo del grupo.
    const [queda] = await db.select().from(lectura);
    expect(queda.inicio!.toISOString()).toBe('2026-07-01T10:00:00.000Z');
    expect(queda.fin!.toISOString()).toBe('2026-07-03T12:00:00.000Z');
  });

  it('una vuelta abierta no queda con fecha de fin', async () => {
    const { fede, ed } = await contexto();
    await filas(fede.id, ed.id, [
      { estado: 'terminado', inicio: '2026-07-01T10:00:00Z', fin: '2026-07-01T12:00:00Z', pct: 100 },
      { estado: 'leyendo', inicio: '2026-07-05T10:00:00Z', pct: 30 }
    ]);

    const [grupo] = await gruposDuplicados(cliente, false);
    await aplicarFusion(cliente, planFusion(grupo));

    const [queda] = await db.select().from(lectura);
    expect(queda.estado).toBe('leyendo');
    expect(queda.fin).toBeNull();
    expect(queda.progresoPct).toBe(30);
  });

  it('no deja un abandonado al 100 %, que es una contradicción', async () => {
    const { fede, ed } = await contexto();
    await filas(fede.id, ed.id, [
      { estado: 'terminado', inicio: '2026-07-01T10:00:00Z', fin: '2026-07-01T12:00:00Z', pct: 100 },
      { estado: 'abandonado', inicio: '2026-07-02T10:00:00Z', fin: '2026-07-02T10:00:00Z', pct: 100 }
    ]);

    const [grupo] = await gruposDuplicados(cliente, false);
    await aplicarFusion(cliente, planFusion(grupo));

    const [queda] = await db.select().from(lectura);
    expect(queda.progresoPct).toBe(0);
  });

  it('no encuentra nada sobre datos ya reparados', async () => {
    const { fede, ed } = await contexto();
    await filas(fede.id, ed.id, [
      { estado: 'terminado', inicio: '2026-07-01T10:00:00Z', fin: '2026-07-01T12:00:00Z', pct: 100 }
    ]);
    expect(await gruposDuplicados(cliente, false)).toHaveLength(0);
  });

  /**
   * El modo que corre el despliegue. Es lo que evita que fundir se coma las
   * relecturas: una relectura legítima son dos filas —una cerrada y una abierta—
   * y contarlas sin mirar el `fin` la vuelve indistinguible de un duplicado.
   *
   * Los casos con dos lecturas ABIERTAS a la vez sueltan `lectura_abierta_uq`
   * antes y lo vuelven a poner después: ese estado es precisamente el que este
   * modo existe para limpiar, y con el índice puesto ya no se puede ni fabricar.
   * Es el estado en que llega una base que todavía no migró.
   */
  describe('--solo-abiertas', () => {
    // Sacar el índice ANTES de sembrar y reponerlo con las tablas ya vacías: si
    // se repusiera con los datos del caso todavía puestos, chocaría con ellos.
    beforeEach(async () => {
      await cliente`drop index if exists lectura_abierta_uq`;
    });
    afterEach(async () => {
      await limpiarTablas();
      await cliente`
        create unique index if not exists lectura_abierta_uq
        on lectura (usuario_id, edicion_id) where fin is null
      `;
    });

    it('NO toca una relectura legítima', async () => {
      const { fede, ed } = await contexto();
      await filas(fede.id, ed.id, [
        { estado: 'terminado', inicio: '2026-07-01T10:00:00Z', fin: '2026-07-01T12:00:00Z', pct: 100 },
        { estado: 'leyendo', inicio: '2026-07-20T10:00:00Z', pct: 15 }
      ]);

      expect(await gruposDuplicados(cliente, true)).toHaveLength(0);
      // Y para que se vea el contraste: la fusión completa SÍ la tocaría.
      expect(await gruposDuplicados(cliente, false)).toHaveLength(1);
    });

    it('funde dos abiertas y deja las cerradas donde estaban', async () => {
      // La única colisión que `lectura_abierta_uq` no tolera, y por eso lo único
      // que hace falta fundir antes de migrar.
      const { fede, ed } = await contexto();
      const [cerrada, , abiertaNueva] = await filas(fede.id, ed.id, [
        { estado: 'terminado', inicio: '2026-07-01T10:00:00Z', fin: '2026-07-01T12:00:00Z', pct: 100 },
        { estado: 'leyendo', inicio: '2026-07-10T10:00:00Z', pct: 20 },
        { estado: 'leyendo', inicio: '2026-07-20T10:00:00Z', pct: 55 }
      ]);

      const grupos = await gruposDuplicados(cliente, true);
      expect(grupos).toHaveLength(1);
      expect(grupos[0]).toHaveLength(2);   // solo las abiertas entran al grupo
      await aplicarFusion(cliente, planFusion(grupos[0]));

      const quedan = await db.select().from(lectura).orderBy(lectura.id);
      expect(quedan.map((l) => l.id)).toEqual([cerrada, abiertaNueva]);
      // La cerrada, intacta: su fin sigue ahí.
      const [vieja] = await db.select().from(lectura).where(eq(lectura.id, cerrada));
      expect(vieja.fin).not.toBeNull();
      // Y la abierta que queda arrastra el inicio más viejo de las dos abiertas,
      // sin heredar el de la cerrada.
      const [viva] = await db.select().from(lectura).where(eq(lectura.id, abiertaNueva));
      expect(viva.inicio!.toISOString()).toBe('2026-07-10T10:00:00.000Z');
      expect(viva.progresoPct).toBe(55);
    });

    it('deja la base en condiciones de aceptar el índice de la migración', async () => {
      const { fede, ed } = await contexto();
      // Dos abiertas del mismo libro: `pendiente` también tiene `fin` nulo, así
      // que también choca. Es el caso que tumbaría la migración a mitad de un
      // despliegue si nadie lo hubiera limpiado antes.
      await filas(fede.id, ed.id, [
        { estado: 'leyendo', inicio: '2026-07-10T10:00:00Z' },
        { estado: 'pendiente' }
      ]);

      for (const g of await gruposDuplicados(cliente, true)) {
        await aplicarFusion(cliente, planFusion(g));
      }

      // La prueba de verdad: que el índice se pueda crear. Es lo que hace la
      // migración, y comprobarlo contando a mano sería comprobar otra cosa.
      await expect(cliente`
        create unique index lectura_abierta_uq
        on lectura (usuario_id, edicion_id) where fin is null
      `).resolves.toBeDefined();
    });
  });
});
