import { randomUUID } from 'node:crypto';
import { eq, inArray, sql } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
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

const edicionesDelTest: number[] = [];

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
  edicionesDelTest.push(publicacion.id);
  return publicacion.id;
}

async function trabajo(edicionId: number) {
  const [fila] = await db.select().from(trabajoIndexacionSemantica)
    .where(eq(trabajoIndexacionSemantica.edicionId, edicionId));
  return fila;
}

async function conTrabajosAislados<T>(
  edicionIds: number[],
  accion: () => Promise<T>
): Promise<T> {
  const ids = sql.join(edicionIds.map((id) => sql`${id}`), sql`, `);
  return db.transaction(async (tx) => {
    await tx.execute(sql`
      select edicion_id
      from trabajo_indexacion_semantica
      where edicion_id not in (${ids})
        and proximo_intento <= now()
        and (reservado_hasta is null or reservado_hasta <= now())
      for update
    `);
    return accion();
  });
}

async function reclamarPropio(edicionId: number): Promise<TrabajoReclamado> {
  const [propio] = await conTrabajosAislados([edicionId], () =>
    reclamarTrabajosIndexacion({ limite: 1, leaseMs: 60_000 }));
  if (!propio) throw new Error(`No se reclamó el trabajo de la edición ${edicionId}.`);
  return propio;
}

afterEach(async () => {
  if (edicionesDelTest.length > 0) {
    await db.update(trabajoIndexacionSemantica).set({
      proximoIntento: new Date('2100-01-01T00:00:00.000Z'),
      reservadoHasta: null,
      tokenReclamacion: null
    }).where(inArray(trabajoIndexacionSemantica.edicionId, [...edicionesDelTest]));
  }
  edicionesDelTest.length = 0;
});

describe('cola durable de indexación semántica', () => {
  it('deduplica una tanda y crea una única versión inicial', async () => {
    const edicionId = await crearEdicionAislada();

    expect(await encolarIndexacionSemantica([edicionId, edicionId])).toBe(1);
    expect(await trabajo(edicionId)).toMatchObject({
      edicionId,
      version: 1,
      intentos: 0,
      ultimoError: null,
      reservadoHasta: null,
      tokenReclamacion: null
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
    const primero = await crearEdicionAislada();
    const segundo = await crearEdicionAislada();
    await encolarIndexacionSemantica([primero, segundo]);

    const reclamados = await conTrabajosAislados([primero], () =>
      reclamarTrabajosIndexacion({ limite: 1, leaseMs: 60_000 }));

    expect(reclamados).toEqual([{
      edicionId: primero,
      version: 1,
      tokenReclamacion: expect.any(String)
    }]);
    expect((await trabajo(primero))?.reservadoHasta?.getTime()).toBeGreaterThan(Date.now());
    expect((await trabajo(segundo))?.reservadoHasta).toBeNull();
  });

  it('dos reclamadores simultáneos no reciben el mismo trabajo', async () => {
    const primero = await crearEdicionAislada();
    const segundo = await crearEdicionAislada();
    await encolarIndexacionSemantica([primero, segundo]);

    const tandas = await conTrabajosAislados([primero, segundo], () => Promise.all([
      reclamarTrabajosIndexacion({ limite: 1, leaseMs: 60_000 }),
      reclamarTrabajosIndexacion({ limite: 1, leaseMs: 60_000 })
    ]));

    expect(tandas.flat().map(({ edicionId }) => edicionId).sort((a, b) => a - b))
      .toEqual([primero, segundo]);
  });

  it('completa únicamente la versión reclamada', async () => {
    const edicionId = await crearEdicionAislada();
    await encolarIndexacionSemantica([edicionId]);
    const reclamado = await reclamarPropio(edicionId);

    expect(await completarTrabajosIndexacion([reclamado])).toBe(1);
    expect(await trabajo(edicionId)).toBeUndefined();
  });

  it('no completa una versión reencolada y libera su lease para procesarla de nuevo', async () => {
    const edicionId = await crearEdicionAislada();
    await encolarIndexacionSemantica([edicionId]);
    const reclamado = await reclamarPropio(edicionId);
    await encolarIndexacionSemantica([edicionId]);

    expect(await completarTrabajosIndexacion([reclamado])).toBe(0);
    const actual = await trabajo(edicionId);
    expect(actual).toMatchObject({
      version: reclamado.version + 1,
      intentos: 0,
      reservadoHasta: null,
      tokenReclamacion: null
    });
    expect(actual?.proximoIntento.getTime()).toBeLessThanOrEqual(Date.now());
  });

  it('reintenta la versión reclamada con error truncado y demora futura', async () => {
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
      reservadoHasta: null,
      tokenReclamacion: null
    });
    expect(actual?.proximoIntento.getTime()).toBeGreaterThan(antes);
  });

  it('un retry antiguo libera la versión reencolada con su mismo lease para reclamarla ya', async () => {
    const edicionId = await crearEdicionAislada();
    await encolarIndexacionSemantica([edicionId]);
    const reclamado = await reclamarPropio(edicionId);
    await encolarIndexacionSemantica([edicionId]);

    expect(await reintentarTrabajosIndexacion([reclamado], 'fallo viejo')).toBe(0);
    expect(await trabajo(edicionId)).toMatchObject({
      version: reclamado.version + 1,
      intentos: 0,
      ultimoError: null,
      reservadoHasta: null,
      tokenReclamacion: null
    });
    expect((await trabajo(edicionId))?.proximoIntento.getTime()).toBeLessThanOrEqual(Date.now());

    const siguiente = await reclamarPropio(edicionId);
    expect(siguiente).toMatchObject({
      edicionId,
      version: reclamado.version + 1,
      tokenReclamacion: expect.not.stringMatching(reclamado.tokenReclamacion)
    });
  });

  it('un lease expirado no puede borrar, liberar ni reintentar el lease que lo reemplazó', async () => {
    const edicionId = await crearEdicionAislada();
    await encolarIndexacionSemantica([edicionId]);
    const reclamacionA = await reclamarPropio(edicionId);
    await db.update(trabajoIndexacionSemantica).set({
      reservadoHasta: new Date(Date.now() - 1_000)
    }).where(eq(trabajoIndexacionSemantica.edicionId, edicionId));
    const reclamacionB = await reclamarPropio(edicionId);
    const leaseB = await trabajo(edicionId);

    expect(reclamacionA.version).toBe(reclamacionB.version);
    expect(reclamacionA.tokenReclamacion).not.toBe(reclamacionB.tokenReclamacion);
    expect(await completarTrabajosIndexacion([reclamacionA])).toBe(0);
    expect(await reintentarTrabajosIndexacion([reclamacionA], 'fallo tardío')).toBe(0);
    expect(await trabajo(edicionId)).toMatchObject({
      version: reclamacionB.version,
      reservadoHasta: leaseB?.reservadoHasta,
      tokenReclamacion: reclamacionB.tokenReclamacion,
      intentos: 0,
      ultimoError: null
    });
    expect(await completarTrabajosIndexacion([reclamacionB])).toBe(1);
  });

  it('el retry de A no libera la versión nueva después de que B la reclama', async () => {
    const edicionId = await crearEdicionAislada();
    await encolarIndexacionSemantica([edicionId]);
    const reclamacionA = await reclamarPropio(edicionId);
    await encolarIndexacionSemantica([edicionId]);
    await db.update(trabajoIndexacionSemantica).set({
      reservadoHasta: new Date(Date.now() - 1_000)
    }).where(eq(trabajoIndexacionSemantica.edicionId, edicionId));
    const reclamacionB = await reclamarPropio(edicionId);
    const leaseB = await trabajo(edicionId);

    expect(reclamacionB).toMatchObject({
      edicionId,
      version: reclamacionA.version + 1
    });
    expect(reclamacionB.tokenReclamacion).not.toBe(reclamacionA.tokenReclamacion);
    expect(await reintentarTrabajosIndexacion([reclamacionA], 'fallo tardío de A')).toBe(0);
    expect(await trabajo(edicionId)).toMatchObject({
      version: reclamacionB.version,
      reservadoHasta: leaseB?.reservadoHasta,
      tokenReclamacion: reclamacionB.tokenReclamacion,
      intentos: 0,
      ultimoError: null
    });
    expect(await completarTrabajosIndexacion([reclamacionB])).toBe(1);
  });

  it('un lease expirado no puede completar ni reabrir aunque todavía conserve su token', async () => {
    const edicionId = await crearEdicionAislada();
    await encolarIndexacionSemantica([edicionId]);
    const reclamacion = await reclamarPropio(edicionId);
    await db.update(trabajoIndexacionSemantica).set({
      reservadoHasta: new Date(Date.now() - 1_000)
    }).where(eq(trabajoIndexacionSemantica.edicionId, edicionId));

    expect(await completarTrabajosIndexacion([reclamacion])).toBe(0);
    expect(await trabajo(edicionId)).toMatchObject({
      version: reclamacion.version,
      tokenReclamacion: reclamacion.tokenReclamacion,
      reservadoHasta: expect.any(Date)
    });
  });

  it('un lease expirado no puede reintentar ni modificar la fila aunque conserve su token', async () => {
    const edicionId = await crearEdicionAislada();
    await encolarIndexacionSemantica([edicionId]);
    const reclamacion = await reclamarPropio(edicionId);
    await db.update(trabajoIndexacionSemantica).set({
      reservadoHasta: new Date(Date.now() - 1_000)
    }).where(eq(trabajoIndexacionSemantica.edicionId, edicionId));
    const antes = await trabajo(edicionId);

    expect(await reintentarTrabajosIndexacion([reclamacion], 'fallo tardío')).toBe(0);
    expect(await trabajo(edicionId)).toEqual(antes);
  });

  it('cuenta sólo trabajos vencidos que no tienen un lease vigente', async () => {
    const antes = await pendientesIndexacionSemantica();
    const edicionId = await crearEdicionAislada();
    await encolarIndexacionSemantica([edicionId]);

    expect(await pendientesIndexacionSemantica()).toBe(antes + 1);
  });
});
