import { randomUUID } from 'node:crypto';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import {
  encolarIndexacionSemantica,
  reclamarTrabajosIndexacion,
  type TrabajoReclamado
} from '../../src/lib/server/busqueda/cola-indexacion';
import {
  prepararIndexacionEdicion
} from '../../src/lib/server/busqueda/indice-semantico';
import {
  ejecutarTrabajosIndexacion
} from '../../src/lib/server/busqueda/procesador-indexacion';
import type { ClienteEmbeddings } from '../../src/lib/server/busqueda/openrouter-embeddings';
import { db } from '../../src/lib/server/db';
import {
  edicion,
  fragmentoSemantico,
  obra,
  trabajoIndexacionSemantica
} from '../../src/lib/server/db/schema';

const ESPACIO = 'openai/text-embedding-3-small:dimensions=1024:chunks=v1';
const obrasDelTest: number[] = [];

function diferido() {
  let resolver!: () => void;
  const promesa = new Promise<void>((resolve) => { resolver = resolve; });
  return { promesa, resolver };
}

function cliente(embed: ClienteEmbeddings['embed']): ClienteEmbeddings {
  return {
    modelo: 'openai/text-embedding-3-small',
    espacio: ESPACIO,
    dimensiones: 1024,
    embed
  };
}

async function crearEdicionS1() {
  const sufijo = randomUUID();
  const [libro] = await db.insert(obra).values({
    tituloCanonico: `Fence ${sufijo}`,
    tituloNorm: `fence ${sufijo}`
  }).returning({ id: obra.id });
  obrasDelTest.push(libro.id);
  const [publicacion] = await db.insert(edicion).values({
    obraId: libro.id,
    titulo: `Fence ${sufijo}`,
    tituloNorm: `fence ${sufijo}`,
    sinopsis: 'S1: catálogo anterior.'
  }).returning({ id: edicion.id });
  return publicacion.id;
}

async function conTrabajoAislado<T>(edicionId: number, accion: () => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`
      select edicion_id
      from trabajo_indexacion_semantica
      where edicion_id <> ${edicionId}
        and proximo_intento <= now()
        and (reservado_hasta is null or reservado_hasta <= now())
      for update
    `);
    return accion();
  });
}

async function reclamarPropio(edicionId: number): Promise<TrabajoReclamado> {
  const [reclamado] = await conTrabajoAislado(edicionId, () =>
    reclamarTrabajosIndexacion({ limite: 1, leaseMs: 60_000 }));
  if (!reclamado || reclamado.edicionId !== edicionId) {
    throw new Error(`No se reclamó el trabajo de la edición ${edicionId}.`);
  }
  return reclamado;
}

async function trabajo(edicionId: number) {
  const [fila] = await db.select().from(trabajoIndexacionSemantica)
    .where(eq(trabajoIndexacionSemantica.edicionId, edicionId));
  return fila;
}

afterEach(async () => {
  if (obrasDelTest.length > 0) {
    await db.delete(obra).where(inArray(obra.id, [...obrasDelTest]));
  }
  obrasDelTest.length = 0;
});

describe('fence transaccional del índice semántico', () => {
  it('A vencido no sobrescribe S2 ni altera la cola después de que B confirma', async () => {
    const edicionId = await crearEdicionS1();
    await encolarIndexacionSemantica([edicionId]);
    const reclamacionA = await reclamarPropio(edicionId);
    const planS1 = await prepararIndexacionEdicion(edicionId, ESPACIO);
    if (!planS1) throw new Error('S1 debería producir un plan.');

    const embeddingsIniciados = diferido();
    const liberarEmbeddingsA = diferido();
    const ejecucionA = ejecutarTrabajosIndexacion(
      [planS1],
      [reclamacionA],
      cliente(async (textos) => {
        embeddingsIniciados.resolver();
        await liberarEmbeddingsA.promesa;
        return textos.map(() => Array(1024).fill(0.1));
      })
    );
    await embeddingsIniciados.promesa;

    await db.update(trabajoIndexacionSemantica).set({
      reservadoHasta: new Date(Date.now() - 1_000)
    }).where(eq(trabajoIndexacionSemantica.edicionId, edicionId));
    await db.update(edicion).set({ sinopsis: 'S2: catálogo vigente.' })
      .where(eq(edicion.id, edicionId));
    await encolarIndexacionSemantica([edicionId]);

    const reclamacionB = await reclamarPropio(edicionId);
    const planS2 = await prepararIndexacionEdicion(edicionId, ESPACIO);
    if (!planS2) throw new Error('S2 debería producir un plan.');
    await expect(ejecutarTrabajosIndexacion(
      [planS2],
      [reclamacionB],
      cliente(async (textos) => textos.map(() => Array(1024).fill(0.2)))
    )).resolves.toMatchObject({ completados: 1 });
    expect(await trabajo(edicionId)).toBeUndefined();

    liberarEmbeddingsA.resolver();
    await expect(ejecucionA).resolves.toEqual({
      creados: 0,
      actualizados: 0,
      omitidos: 0,
      eliminados: 0,
      completados: 0
    });

    const fragmentos = await db.select().from(fragmentoSemantico).where(and(
      eq(fragmentoSemantico.edicionId, edicionId),
      eq(fragmentoSemantico.espacio, ESPACIO)
    ));
    expect(fragmentos.find(({ tipo }) => tipo === 'sinopsis')?.texto)
      .toContain('S2: catálogo vigente.');
    expect(fragmentos.some(({ texto }) => texto.includes('S1: catálogo anterior.'))).toBe(false);
    expect(await trabajo(edicionId)).toBeUndefined();
  });
});
