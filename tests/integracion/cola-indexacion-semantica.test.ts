import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { encolarIndexacionSemantica } from '../../src/lib/server/busqueda/cola-indexacion';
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

    const antes = new Date();
    expect(await encolarIndexacionSemantica([edicionId])).toBe(1);
    expect(await trabajo(edicionId)).toMatchObject({
      version: 2,
      intentos: 0,
      ultimoError: null,
      reservadoHasta
    });
    expect((await trabajo(edicionId))?.proximoIntento.getTime()).toBeGreaterThanOrEqual(antes.getTime());
  });
});
