import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { eq } from 'drizzle-orm';
import { db } from '../../src/lib/server/db';
import {
  localizacion, usuario, sitio, obra, edicion, ejemplar, loteImport, revisionDuplicado
} from '../../src/lib/server/db/schema';
import { parsearCsv } from '../../src/lib/server/importacion/csv';
import { proponerMapeo } from '../../src/lib/server/importacion/mapeo';
import {
  previsualizar, confirmarImportacion, revertirLote, lotesReversibles, ejemplaresDelLote
} from '../../src/lib/server/importacion/ejecutar';
import { asignarSitioEnBloque } from '../../src/lib/server/ejemplares/sitios';
import { marcarEstado } from '../../src/lib/server/lecturas';
import { prestar } from '../../src/lib/server/ejemplares/prestamos';
import { limpiarTablas } from '../ayudas/db';

const goodreads = readFileSync('tests/fixtures/goodreads.csv', 'utf8');

async function propietario() {
  const [casa] = await db.insert(localizacion).values({ nombre: 'Casa' }).returning();
  const [u] = await db.insert(usuario).values({
    nombre: 'Fede', email: 'f@e.com', hashPassword: 'x', rol: 'admin', localizacionId: casa.id
  }).returning();
  return u.id;
}

function preparar() {
  const { cabeceras, filas } = parsearCsv(goodreads);
  return { filas, mapeo: proponerMapeo(cabeceras) };
}

describe('previsualizar', () => {
  beforeEach(limpiarTablas);

  it('cuenta los destinos sin escribir nada', async () => {
    const { filas, mapeo } = preparar();
    const p = await previsualizar(filas, mapeo);

    expect(p.total).toBe(3);
    expect(p.nuevos).toBe(3);
    expect(await db.select().from(edicion)).toHaveLength(0);
    expect(await db.select().from(ejemplar)).toHaveLength(0);
    expect(await db.select().from(obra)).toHaveLength(0);
    // Si una regresión hiciera pasar la previsualización por altaLibro, un
    // caso que el resolvedor quiere revisar dejaría rastro acá: es el punto
    // más sensible para detectar que "no escribe nada" se rompió de verdad.
    expect(await db.select().from(revisionDuplicado)).toHaveLength(0);
  });

  it('detecta los que ya existen en el catálogo', async () => {
    const p = await propietario();
    const { filas, mapeo } = preparar();
    await confirmarImportacion({
      usuarioId: p, nombreArchivo: 'primera.csv', origen: 'goodreads', filas, mapeo
    });

    const segunda = await previsualizar(filas, mapeo);
    expect(segunda.existentes).toBe(3);
    expect(segunda.nuevos).toBe(0);
  });
});

describe('confirmarImportacion', () => {
  beforeEach(limpiarTablas);

  it('crea ediciones y ejemplares físicos etiquetados con el lote', async () => {
    const p = await propietario();
    const { filas, mapeo } = preparar();
    const { loteId, resumen } = await confirmarImportacion({
      usuarioId: p, nombreArchivo: 'goodreads.csv', origen: 'goodreads', filas, mapeo
    });

    expect(resumen.nuevos).toBe(3);
    const ejemplares = await db.select().from(ejemplar).where(eq(ejemplar.loteId, loteId));
    expect(ejemplares).toHaveLength(3);
    expect(ejemplares.every((e) => e.tipo === 'fisico')).toBe(true);
    // Ninguna app de tracking exporta sitio: llegan sin asignar.
    expect(ejemplares.every((e) => e.sitioId === null)).toBe(true);
  });

  it('registra el lote con el número de filas', async () => {
    const p = await propietario();
    const { filas, mapeo } = preparar();
    const { loteId } = await confirmarImportacion({
      usuarioId: p, nombreArchivo: 'goodreads.csv', origen: 'goodreads', filas, mapeo
    });
    const [lote] = await db.select().from(loteImport).where(eq(loteImport.id, loteId));
    expect(lote.filas).toBe(3);
    expect(lote.nombreArchivo).toBe('goodreads.csv');
  });
});

describe('revertirLote', () => {
  beforeEach(limpiarTablas);

  it('borra los ejemplares del lote y lo marca revertido', async () => {
    const p = await propietario();
    const { filas, mapeo } = preparar();
    const { loteId } = await confirmarImportacion({
      usuarioId: p, nombreArchivo: 'g.csv', origen: 'goodreads', filas, mapeo
    });

    const r = await revertirLote(loteId);
    expect(r.ejemplaresBorrados).toBe(3);
    expect(await db.select().from(ejemplar)).toHaveLength(0);

    const [lote] = await db.select().from(loteImport).where(eq(loteImport.id, loteId));
    expect(lote.revertido).not.toBeNull();
  });

  it('se niega a revertir si algún libro del lote ya tiene lecturas', async () => {
    const p = await propietario();
    const { filas, mapeo } = preparar();
    const { loteId } = await confirmarImportacion({
      usuarioId: p, nombreArchivo: 'g.csv', origen: 'goodreads', filas, mapeo
    });

    const [ej] = await db.select().from(ejemplar).where(eq(ejemplar.loteId, loteId));
    await marcarEstado(p, ej.edicionId, 'leyendo');

    await expect(revertirLote(loteId)).rejects.toThrow(/lecturas/i);
    expect(await db.select().from(ejemplar)).toHaveLength(3);
  });

  it('se niega a revertir si algún ejemplar del lote fue prestado', async () => {
    const p = await propietario();
    const [admin] = await db.select().from(usuario).where(eq(usuario.id, p));
    const { filas, mapeo } = preparar();
    const { loteId } = await confirmarImportacion({
      usuarioId: p, nombreArchivo: 'g.csv', origen: 'goodreads', filas, mapeo
    });

    const [ej] = await db.select().from(ejemplar).where(eq(ejemplar.loteId, loteId));
    await prestar(admin, ej.id, { texto: 'Un vecino' });

    await expect(revertirLote(loteId)).rejects.toThrow(/prestad/i);
    expect(await db.select().from(ejemplar)).toHaveLength(3);
  });

  it('se niega a revertir dos veces', async () => {
    const p = await propietario();
    const { filas, mapeo } = preparar();
    const { loteId } = await confirmarImportacion({
      usuarioId: p, nombreArchivo: 'g.csv', origen: 'goodreads', filas, mapeo
    });
    await revertirLote(loteId);
    await expect(revertirLote(loteId)).rejects.toThrow();
  });
});

describe('lo que necesitan las pantallas de importación', () => {
  beforeEach(limpiarTablas);

  it('lista los lotes sin revertir, del más nuevo al más viejo', async () => {
    const p = await propietario();
    const { filas, mapeo } = preparar();
    const primero = await confirmarImportacion({
      usuarioId: p, nombreArchivo: 'uno.csv', origen: 'goodreads', filas, mapeo
    });
    const segundo = await confirmarImportacion({
      usuarioId: p, nombreArchivo: 'dos.csv', origen: 'goodreads', filas, mapeo
    });

    expect((await lotesReversibles()).map((l) => l.id))
      .toEqual([segundo.loteId, primero.loteId]);

    // Un lote revertido deja de ofrecerse: revertirlo de nuevo solo daría el
    // error de "ya fue revertido".
    await revertirLote(primero.loteId);
    expect((await lotesReversibles()).map((l) => l.id)).toEqual([segundo.loteId]);
  });

  it('devuelve los ids de los ejemplares de un lote, y solo de ese lote', async () => {
    const p = await propietario();
    const { filas, mapeo } = preparar();
    const uno = await confirmarImportacion({
      usuarioId: p, nombreArchivo: 'uno.csv', origen: 'goodreads', filas, mapeo
    });
    const dos = await confirmarImportacion({
      usuarioId: p, nombreArchivo: 'dos.csv', origen: 'goodreads', filas, mapeo
    });

    const deUno = await ejemplaresDelLote(uno.loteId);
    const deDos = await ejemplaresDelLote(dos.loteId);
    expect(deUno).toHaveLength(3);
    expect(deUno.some((id) => deDos.includes(id))).toBe(false);
  });

  it('ubicar en bloque un lote entero mueve todos sus ejemplares', async () => {
    const p = await propietario();
    const [u] = await db.select().from(usuario).where(eq(usuario.id, p));
    const [casa] = await db.select().from(localizacion).limit(1);
    const [estante] = await db.insert(sitio)
      .values({ localizacionId: casa.id, nombre: 'Living' }).returning();

    const { filas, mapeo } = preparar();
    const { loteId } = await confirmarImportacion({
      usuarioId: p, nombreArchivo: 'g.csv', origen: 'goodreads', filas, mapeo
    });

    // Es el camino exacto que recorre la acción `?/ubicar` de /importar: los
    // ids salen del lote en el servidor, no del formulario.
    const movidos = await asignarSitioEnBloque(u, await ejemplaresDelLote(loteId), estante.id);
    expect(movidos).toBe(3);

    const tras = await db.select().from(ejemplar).where(eq(ejemplar.loteId, loteId));
    expect(tras.every((e) => e.sitioId === estante.id)).toBe(true);
  });
});
