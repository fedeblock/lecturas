import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import {
  completarTrabajosIndexacion,
  encolarIndexacionSemantica,
  pendientesIndexacionSemantica,
  reclamarTrabajosIndexacion,
  reintentarTrabajosIndexacion,
  type TrabajoReclamado
} from '../../src/lib/server/busqueda/cola-indexacion';
import { db } from '../../src/lib/server/db';
import {
  edicion,
  obra,
  trabajoIndexacionSemantica
} from '../../src/lib/server/db/schema';

async function crearEdicionAislada() {
  const sufijo = randomUUID();
  const [libro] = await db.insert(obra).values({
    tituloCanonico: `Cola ${sufijo}`,
    tituloNorm: `cola ${sufijo}`
  }).returning({ id: obra.id });
  const [publicacion] = await db.insert(edicion).values({
    obraId: libro.id,
    titulo: `Cola ${sufijo}`,
    tituloNorm: `cola ${sufijo}`
  }).returning({ id: edicion.id });
  return publicacion.id;
}

async function trabajo(edicionId: number) {
  const [fila] = await db.select().from(trabajoIndexacionSemantica)
    .where(eq(trabajoIndexacionSemantica.edicionId, edicionId));
  return fila;
}

async function reservarPendientesPrevios() {
  await reclamarTrabajosIndexacion({ limite: 100_000, leaseMs: 60 * 60_000 });
}

async function reclamarPropio(edicionId: number): Promise<TrabajoReclamado> {
  const reclamados = await reclamarTrabajosIndexacion({ limite: 100_000, leaseMs: 60_000 });
  const propio = reclamados.find((fila) => fila.edicionId === edicionId);
  if (!propio) throw new Error(`No se reclamó el trabajo de la edición ${edicionId}.`);
  return propio;
}

describe('cola durable de indexación semántica', () => {
  it('deduplica una tanda y crea una única versión inicial', async () => {
    const edicionId = await crearEdicionAislada();

    expect(await encolarIndexacionSemantica([edicionId, edicionId])).toBe(1);
    expect(await trabajo(edicionId)).toMatchObject({
      edicionId,
      version: 1,
      intentos: 0,
      ultimoError: null,
      reservadoHasta: null
    });
  });

  it('ignora IDs no positivos o no enteros sin ejecutar un insert', async () => {
    await expect(encolarIndexacionSemantica([])).resolves.toBe(0);
    await expect(encolarIndexacionSemantica([0, -1, 1.5, Number.NaN])).resolves.toBe(0);
  });

  it('usa el ejecutor recibido para que el enqueue sea parte de su transacción', async () => {
    const edicionId = await crearEdicionAislada();

    await expect(db.transaction(async (tx) => {
      await encolarIndexacionSemantica([edicionId], tx);
      throw new Error('rollback deliberado');
    })).rejects.toThrow('rollback deliberado');

    expect(await trabajo(edicionId)).toBeUndefined();
  });

  it('reencola con una versión nueva sin romper un lease vigente', async () => {
    const edicionId = await crearEdicionAislada();
    await encolarIndexacionSemantica([edicionId]);
    const reservadoHasta = new Date(Date.now() + 60_000);
    await db.update(trabajoIndexacionSemantica).set({
      intentos: 3,
      proximoIntento: new Date(Date.now() + 3_600_000),
      reservadoHasta,
      ultimoError: 'fallo anterior'
    }).where(eq(trabajoIndexacionSemantica.edicionId, edicionId));

    const antes = Date.now();
    expect(await encolarIndexacionSemantica([edicionId])).toBe(1);
    expect(await trabajo(edicionId)).toMatchObject({
      version: 2,
      intentos: 0,
      ultimoError: null,
      reservadoHasta
    });
    const proximoIntento = (await trabajo(edicionId))?.proximoIntento.getTime();
    expect(proximoIntento).toBeGreaterThanOrEqual(antes - 100);
    expect(proximoIntento).toBeLessThanOrEqual(Date.now());
  });

  it('reclama hasta el límite y deja el resto disponible', async () => {
    await reservarPendientesPrevios();
    const primero = await crearEdicionAislada();
    const segundo = await crearEdicionAislada();
    await encolarIndexacionSemantica([primero, segundo]);

    const reclamados = await reclamarTrabajosIndexacion({ limite: 1, leaseMs: 60_000 });

    expect(reclamados).toEqual([{ edicionId: primero, version: 1 }]);
    expect((await trabajo(primero))?.reservadoHasta?.getTime()).toBeGreaterThan(Date.now());
    expect((await trabajo(segundo))?.reservadoHasta).toBeNull();
  });

  it('dos reclamadores simultáneos no reciben el mismo trabajo', async () => {
    await reservarPendientesPrevios();
    const primero = await crearEdicionAislada();
    const segundo = await crearEdicionAislada();
    await encolarIndexacionSemantica([primero, segundo]);

    const tandas = await Promise.all([
      reclamarTrabajosIndexacion({ limite: 1, leaseMs: 60_000 }),
      reclamarTrabajosIndexacion({ limite: 1, leaseMs: 60_000 })
    ]);

    expect(tandas.flat().map(({ edicionId }) => edicionId).sort((a, b) => a - b))
      .toEqual([primero, segundo]);
  });

  it('completa únicamente la versión reclamada', async () => {
    await reservarPendientesPrevios();
    const edicionId = await crearEdicionAislada();
    await encolarIndexacionSemantica([edicionId]);
    const reclamado = await reclamarPropio(edicionId);

    expect(await completarTrabajosIndexacion([reclamado])).toBe(1);
    expect(await trabajo(edicionId)).toBeUndefined();
  });

  it('no completa una versión reencolada y libera su lease para procesarla de nuevo', async () => {
    await reservarPendientesPrevios();
    const edicionId = await crearEdicionAislada();
    await encolarIndexacionSemantica([edicionId]);
    const reclamado = await reclamarPropio(edicionId);
    await encolarIndexacionSemantica([edicionId]);

    expect(await completarTrabajosIndexacion([reclamado])).toBe(0);
    const actual = await trabajo(edicionId);
    expect(actual).toMatchObject({
      version: reclamado.version + 1,
      intentos: 0,
      reservadoHasta: null
    });
    expect(actual?.proximoIntento.getTime()).toBeLessThanOrEqual(Date.now());
  });

  it('reintenta la versión reclamada con error truncado y demora futura', async () => {
    await reservarPendientesPrevios();
    const edicionId = await crearEdicionAislada();
    await encolarIndexacionSemantica([edicionId]);
    const reclamado = await reclamarPropio(edicionId);
    const antes = Date.now();

    expect(await reintentarTrabajosIndexacion([reclamado], new Error('x'.repeat(700)))).toBe(1);
    const actual = await trabajo(edicionId);
    expect(actual).toMatchObject({
      version: reclamado.version,
      intentos: 1,
      ultimoError: 'x'.repeat(500),
      reservadoHasta: null
    });
    expect(actual?.proximoIntento.getTime()).toBeGreaterThan(antes);
  });

  it('no aplica un retry antiguo sobre una versión reencolada', async () => {
    await reservarPendientesPrevios();
    const edicionId = await crearEdicionAislada();
    await encolarIndexacionSemantica([edicionId]);
    const reclamado = await reclamarPropio(edicionId);
    await encolarIndexacionSemantica([edicionId]);

    expect(await reintentarTrabajosIndexacion([reclamado], 'fallo viejo')).toBe(0);
    expect(await trabajo(edicionId)).toMatchObject({
      version: reclamado.version + 1,
      intentos: 0,
      ultimoError: null
    });
  });

  it('cuenta sólo trabajos vencidos que no tienen un lease vigente', async () => {
    await reservarPendientesPrevios();
    expect(await pendientesIndexacionSemantica()).toBe(0);
    const edicionId = await crearEdicionAislada();
    await encolarIndexacionSemantica([edicionId]);

    expect(await pendientesIndexacionSemantica()).toBe(1);
  });
});
