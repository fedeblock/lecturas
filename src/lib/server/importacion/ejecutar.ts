import { eq, inArray } from 'drizzle-orm';
import { db } from '../db';
import { ejemplar, loteImport, lectura, prestamo } from '../db/schema';
import { resolver, altaLibro } from '../catalogo/resolver';
import { aLibroEntrante, type Mapeo } from './mapeo';
import type { FilaCsv } from './csv';

export type DestinoFila = 'nuevo' | 'existente' | 'revision' | 'invalida';

export type Previsualizacion = {
  total: number; nuevos: number; existentes: number; enRevision: number; invalidas: number;
  muestra: { fila: number; titulo: string; destino: DestinoFila }[];
};

const MUESTRA = 30;

/**
 * Calcula a dónde iría cada fila SIN escribir nada. Es el paso obligatorio
 * antes de confirmar: con 3000 filas, ver el resultado antes importa más que
 * la comodidad de un botón único.
 */
export async function previsualizar(filas: FilaCsv[], mapeo: Mapeo): Promise<Previsualizacion> {
  const p: Previsualizacion = {
    total: filas.length, nuevos: 0, existentes: 0, enRevision: 0, invalidas: 0, muestra: []
  };

  for (const [i, fila] of filas.entries()) {
    const libro = aLibroEntrante(fila, mapeo);
    let destino: DestinoFila;

    if (!libro) {
      destino = 'invalida';
      p.invalidas++;
    } else {
      const r = await resolver(libro);
      destino = r.tipo === 'revisar' ? 'revision'
        : r.tipo === 'nuevo' ? 'nuevo'
        : 'existente';
      if (destino === 'revision') p.enRevision++;
      else if (destino === 'nuevo') p.nuevos++;
      else p.existentes++;
    }

    if (p.muestra.length < MUESTRA) {
      p.muestra.push({ fila: i + 1, titulo: libro?.titulo ?? '(sin título)', destino });
    }
  }
  return p;
}

export async function confirmarImportacion(opciones: {
  usuarioId: number;
  nombreArchivo: string;
  origen: string;
  filas: FilaCsv[];
  mapeo: Mapeo;
}): Promise<{ loteId: number; resumen: Previsualizacion }> {
  const [lote] = await db.insert(loteImport).values({
    usuarioId: opciones.usuarioId,
    origen: opciones.origen,
    nombreArchivo: opciones.nombreArchivo,
    filas: opciones.filas.length
  }).returning();

  const resumen: Previsualizacion = {
    total: opciones.filas.length, nuevos: 0, existentes: 0, enRevision: 0, invalidas: 0, muestra: []
  };

  for (const fila of opciones.filas) {
    const libro = aLibroEntrante(fila, opciones.mapeo);
    if (!libro) { resumen.invalidas++; continue; }

    const r = await resolver(libro);
    const alta = await altaLibro(libro, r);
    if (!alta) { resumen.enRevision++; continue; }

    // Todo lo que llega por CSV es un ejemplar físico sin ubicación: ninguna
    // app de tracking exporta dónde está el libro. La ubicación se asigna
    // después, en bloque.
    await db.insert(ejemplar).values({
      edicionId: alta.edicionId,
      propietarioId: opciones.usuarioId,
      tipo: 'fisico',
      loteId: lote.id
    });

    if (r.tipo === 'nuevo') resumen.nuevos++;
    else resumen.existentes++;
  }

  return { loteId: lote.id, resumen };
}

/**
 * Deshace una importación entera. Se niega si algún libro del lote ya tiene
 * lecturas, o si algún ejemplar del lote ya fue prestado (aunque el préstamo
 * esté cerrado): en cualquiera de los dos casos el dato dejó de ser "lo que
 * trajo el CSV" y pasó a cargar un hecho real — alguien lo leyó o alguien lo
 * tuvo prestado. Además, borrar un ejemplar con préstamos fallaría igual en
 * el motor: `prestamo.ejemplarId` tiene ON DELETE RESTRICT, así que sin este
 * chequeo el error llegaría como una violación de clave foránea cruda en vez
 * de un mensaje legible.
 */
export async function revertirLote(loteId: number): Promise<{ ejemplaresBorrados: number }> {
  const [lote] = await db.select().from(loteImport).where(eq(loteImport.id, loteId)).limit(1);
  if (!lote) throw new Error('No existe ese lote.');
  if (lote.revertido) throw new Error('Ese lote ya fue revertido.');

  const delLote = await db.select({ id: ejemplar.id, edicionId: ejemplar.edicionId })
    .from(ejemplar).where(eq(ejemplar.loteId, loteId));

  if (delLote.length > 0) {
    const conLecturas = await db.select({ id: lectura.id }).from(lectura)
      .where(inArray(lectura.edicionId, delLote.map((e) => e.edicionId)))
      .limit(1);

    if (conLecturas.length > 0) {
      throw new Error('No se puede revertir: hay lecturas o notas sobre libros de este lote.');
    }

    const conPrestamos = await db.select({ id: prestamo.id }).from(prestamo)
      .where(inArray(prestamo.ejemplarId, delLote.map((e) => e.id)))
      .limit(1);

    if (conPrestamos.length > 0) {
      throw new Error('No se puede revertir: hay ejemplares de este lote que fueron prestados.');
    }

    await db.delete(ejemplar).where(eq(ejemplar.loteId, loteId));
  }

  await db.update(loteImport).set({ revertido: new Date() }).where(eq(loteImport.id, loteId));
  return { ejemplaresBorrados: delLote.length };
}
