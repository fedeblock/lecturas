import { and, eq } from 'drizzle-orm';
import { m } from '$lib/paraglide/messages.js';
import { db } from '../db';
import { posicionLectura } from '../db/schema';
import { esLegible } from '../../lector/formatos';
import { lecturaAbierta, actualizarProgreso } from './index';

/**
 * Dónde se quedó alguien leyendo, y qué hace eso con su lectura.
 *
 * La regla de todo el módulo cabe en una frase: **hojear no publica**. Guardar
 * una posición nunca crea una `lectura` ni la cambia de estado. Solo mueve
 * `progresoPct`, y solo si la persona ya declaró que está leyendo el libro.
 */

/** Un CFI cabe de sobra acá; el tope es contra un cuerpo hostil, no un límite real. */
const MAX_CFI = 1000;

export type Posicion = { cfi: string; fraccion: number };

export async function posicionDe(
  usuarioId: number, edicionId: number, formato: string
): Promise<Posicion | null> {
  const [fila] = await db
    .select({ cfi: posicionLectura.cfi, fraccion: posicionLectura.fraccion })
    .from(posicionLectura)
    .where(and(
      eq(posicionLectura.usuarioId, usuarioId),
      eq(posicionLectura.edicionId, edicionId),
      eq(posicionLectura.formato, formato)
    ))
    .limit(1);

  return fila ?? null;
}

/**
 * Guarda la posición, y de paso sincroniza el progreso si corresponde.
 *
 * El `cfi` es opaco: lo produce y lo consume foliate-js, y este módulo solo
 * comprueba que no venga vacío ni desmedido. Interpretarlo en el servidor
 * sería atarse a la forma interna de una librería que declara su API inestable.
 *
 * `progresoPct` se mueve **solo si hay una lectura abierta en `leyendo`**. Ni
 * `pendiente` —que es «quiero leerlo», no «lo estoy leyendo»— ni una lectura
 * cerrada se tocan. El motivo es que `progresoPct` puede estar puesto a mano, y
 * la fracción de un EPUB reflowable —secciones pesadas por bytes— es un proxy
 * ruidoso de cuánto se lleva del libro: no debería pisar un dato mejor sin que
 * nadie lo pida.
 */
export async function guardarPosicion(
  usuarioId: number, edicionId: number, formato: string, posicion: Posicion
): Promise<void> {
  const { cfi, fraccion } = posicion;

  if (!Number.isInteger(fraccion) || fraccion < 0 || fraccion > 100) {
    throw new Error(m.dom_fraccion_rango());
  }
  if (!cfi || cfi.length > MAX_CFI) {
    throw new Error(m.dom_posicion_invalida());
  }
  // El formato viaja en el cuerpo de la petición, así que se comprueba acá y no
  // solo en quien llama: guardar una posición de PDF dejaría una fila que nada
  // sabe leer.
  if (!esLegible(formato)) {
    throw new Error(`El lector no abre ficheros ${formato}.`);
  }

  await db.insert(posicionLectura)
    .values({ usuarioId, edicionId, formato, cfi, fraccion, actualizado: new Date() })
    .onConflictDoUpdate({
      target: [posicionLectura.usuarioId, posicionLectura.edicionId, posicionLectura.formato],
      set: { cfi, fraccion, actualizado: new Date() }
    });

  const abierta = await lecturaAbierta(usuarioId, edicionId);
  if (abierta?.estado === 'leyendo') {
    await actualizarProgreso(abierta.id, usuarioId, fraccion);
  }
}
