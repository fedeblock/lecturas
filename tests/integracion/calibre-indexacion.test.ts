import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { sincronizarCalibre } from '../../src/lib/server/calibre/sync';
import { db } from '../../src/lib/server/db';
import {
  calibreEspejo,
  ejemplar,
  localizacion,
  trabajoIndexacionSemantica,
  usuario
} from '../../src/lib/server/db/schema';
import { crearLibreriaFixture } from '../ayudas/calibre-fixture';

function calibreBookIdAislado(): number {
  return 1_000_000 + Number.parseInt(randomUUID().replaceAll('-', '').slice(0, 7), 16);
}

async function propietarioAislado(sufijo: string): Promise<number> {
  const [casa] = await db.insert(localizacion).values({
    nombre: `Casa indexación Calibre ${sufijo}`
  }).returning({ id: localizacion.id });
  const [propietario] = await db.insert(usuario).values({
    nombre: `Propietario Calibre ${sufijo}`,
    email: `calibre-indexacion-${sufijo}@example.test`,
    hashPassword: 'fixture-no-reset',
    rol: 'admin',
    localizacionId: casa.id
  }).returning({ id: usuario.id });
  return propietario.id;
}

async function edicionDelLibro(calibreBookId: number): Promise<number> {
  const [fila] = await db.select({ edicionId: ejemplar.edicionId }).from(ejemplar)
    .where(eq(ejemplar.calibreBookId, calibreBookId));
  if (!fila) throw new Error(`No existe el ejemplar Calibre ${calibreBookId}.`);
  return fila.edicionId;
}

async function trabajos(edicionId: number) {
  return db.select().from(trabajoIndexacionSemantica)
    .where(eq(trabajoIndexacionSemantica.edicionId, edicionId));
}

describe('indexación incremental tras sincronizar Calibre', () => {
  it('encola libros nuevos y cambiados, pero no vuelve a encolar los omitidos por huella', async () => {
    const sufijo = randomUUID();
    const calibreBookId = calibreBookIdAislado();
    const propietarioId = await propietarioAislado(sufijo);
    const titulo = `Calibre incremental ${sufijo}`;
    const sinCambios = crearLibreriaFixture([{
      id: calibreBookId,
      title: titulo,
      author: `Autora ${sufijo}`,
      comments: 'Sinopsis inicial.'
    }]);

    const primera = await sincronizarCalibre({ rutaLibreria: sinCambios, propietarioId });
    expect(primera.nuevos).toBe(1);
    const edicionId = await edicionDelLibro(calibreBookId);
    expect(await trabajos(edicionId)).toHaveLength(1);

    // Simula que el worker terminó exclusivamente el trabajo de este fixture.
    await db.delete(trabajoIndexacionSemantica)
      .where(eq(trabajoIndexacionSemantica.edicionId, edicionId));

    const segunda = await sincronizarCalibre({ rutaLibreria: sinCambios, propietarioId });
    expect(segunda.omitidos).toBe(1);
    expect(await trabajos(edicionId)).toHaveLength(0);

    const conCambio = crearLibreriaFixture([{
      id: calibreBookId,
      title: titulo,
      author: `Autora ${sufijo}`,
      comments: 'Sinopsis corregida en Calibre.'
    }]);
    const tercera = await sincronizarCalibre({ rutaLibreria: conCambio, propietarioId });
    expect(tercera.actualizados).toBe(1);
    expect(await trabajos(edicionId)).toHaveLength(1);
  });

  it('revierte el espejo si falla el enqueue y lo recupera en la siguiente sincronización', async () => {
    const sufijo = randomUUID();
    const calibreBookId = calibreBookIdAislado();
    const propietarioId = await propietarioAislado(sufijo);
    const rutaLibreria = crearLibreriaFixture([{
      id: calibreBookId,
      title: `Calibre rollback ${sufijo}`,
      author: `Autor ${sufijo}`
    }]);

    await expect(sincronizarCalibre({
      rutaLibreria,
      propietarioId,
      encolar: async () => {
        throw new Error('enqueue local fallido');
      }
    })).rejects.toThrow('enqueue local fallido');

    expect(await db.select().from(calibreEspejo)
      .where(eq(calibreEspejo.calibreBookId, calibreBookId))).toHaveLength(0);
    const edicionId = await edicionDelLibro(calibreBookId);
    expect(await trabajos(edicionId)).toHaveLength(0);

    const recuperada = await sincronizarCalibre({ rutaLibreria, propietarioId });
    expect(recuperada).toMatchObject({ existentes: 1, omitidos: 0 });
    expect(await trabajos(edicionId)).toHaveLength(1);
  });

  it('recupera un cambio H2 cuyo enqueue falló dejando la huella H1', async () => {
    const sufijo = randomUUID();
    const calibreBookId = calibreBookIdAislado();
    const propietarioId = await propietarioAislado(sufijo);
    const titulo = `Calibre actualización rollback ${sufijo}`;
    const h1 = crearLibreriaFixture([{
      id: calibreBookId,
      title: titulo,
      author: `Autora ${sufijo}`,
      comments: 'Sinopsis H1.'
    }]);
    await sincronizarCalibre({ rutaLibreria: h1, propietarioId });
    const edicionId = await edicionDelLibro(calibreBookId);
    await db.delete(trabajoIndexacionSemantica)
      .where(eq(trabajoIndexacionSemantica.edicionId, edicionId));

    const h2 = crearLibreriaFixture([{
      id: calibreBookId,
      title: titulo,
      author: `Autora ${sufijo}`,
      comments: 'Sinopsis H2.'
    }]);
    await expect(sincronizarCalibre({
      rutaLibreria: h2,
      propietarioId,
      encolar: async () => {
        throw new Error('enqueue H2 fallido');
      }
    })).rejects.toThrow('enqueue H2 fallido');
    expect(await trabajos(edicionId)).toHaveLength(0);

    const recuperada = await sincronizarCalibre({ rutaLibreria: h2, propietarioId });
    expect(recuperada).toMatchObject({ existentes: 1, omitidos: 0 });
    expect(await trabajos(edicionId)).toHaveLength(1);
  });
});
