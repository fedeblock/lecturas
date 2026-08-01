import { and, asc, eq } from 'drizzle-orm';
import { db } from '../db';
import { marca, type Marca, type TipoMarca, type Visibilidad } from '../db/schema';
import { esLegible } from '../../lector/formatos';

/**
 * Los marcapáginas, subrayados y notas que alguien dejó en un libro.
 *
 * La regla del módulo es la misma que la de la posición: **hojear no publica**.
 * Crear una marca no crea ninguna `lectura` ni toca `progresoPct`.
 */

/** Un CFI cabe de sobra; el tope es contra un cuerpo hostil. Igual que en la posición. */
const MAX_CFI = 1000;

/**
 * El extracto es para reconocer el sitio en una lista, no para guardar el
 * libro otra vez. Alguien puede seleccionar un capítulo entero antes de
 * subrayar, y eso no debería entrar en la base tal cual.
 */
export const MAX_EXTRACTO = 500;

/** El texto de una nota. Generoso, pero acotado. */
const MAX_TEXTO = 4000;

export type MarcaNueva = {
  tipo: TipoMarca;
  cfi: string;
  fraccion: number;
  extracto?: string | null;
  texto?: string | null;
  visibilidad?: Visibilidad;
};

export async function marcasDe(
  usuarioId: number, edicionId: number, formato: string
): Promise<Marca[]> {
  return db.select().from(marca)
    .where(and(
      eq(marca.usuarioId, usuarioId),
      eq(marca.edicionId, edicionId),
      eq(marca.formato, formato)
    ))
    // Por dónde va el libro, no por cuándo se marcó: la lista del riel se
    // recorre como se lee. `id` desempata para que el orden sea total cuando
    // dos marcas caen en la misma fracción redondeada.
    .orderBy(asc(marca.fraccion), asc(marca.id));
}

export async function crearMarca(
  usuarioId: number, edicionId: number, formato: string, nueva: MarcaNueva
): Promise<Marca> {
  const { tipo, cfi, fraccion } = nueva;

  if (!cfi || cfi.length > MAX_CFI) throw new Error('La posición de la marca no es válida.');
  if (!Number.isInteger(fraccion) || fraccion < 0 || fraccion > 100) {
    throw new Error('La fracción debe ser un entero entre 0 y 100.');
  }
  if (!esLegible(formato)) throw new Error(`El lector no abre ficheros ${formato}.`);

  const texto = nueva.texto?.trim() || null;
  const extracto = nueva.extracto?.trim().slice(0, MAX_EXTRACTO) || null;

  if (tipo === 'nota' && !texto) throw new Error('Una nota necesita texto.');
  if (tipo === 'marcapagina' && (texto || extracto)) {
    throw new Error('Un marcapáginas no lleva texto: es solo un sitio del libro.');
  }
  if (texto && texto.length > MAX_TEXTO) throw new Error('La nota es demasiado larga.');

  // Un marcapáginas no se comparte y no ofrece el control: es un apunte
  // mecánico, no una opinión. Se fuerza acá en vez de confiar en que la
  // pantalla no mande el campo.
  const visibilidad: Visibilidad =
    tipo === 'marcapagina' ? 'privada' : (nueva.visibilidad ?? 'privada');

  // Marcar dos veces el mismo sitio es marcarlo una vez. Se actualiza en vez
  // de fallar: quien subraya algo que ya tenía subrayado no cometió un error.
  const [creada] = await db.insert(marca)
    .values({ usuarioId, edicionId, formato, tipo, cfi, fraccion, extracto, texto, visibilidad })
    .onConflictDoUpdate({
      target: [marca.usuarioId, marca.edicionId, marca.formato, marca.cfi],
      set: { tipo, fraccion, extracto, texto, visibilidad }
    })
    .returning();

  return creada;
}

/** Cambia el texto o la visibilidad de una nota o un subrayado propios. */
export async function editarMarca(
  id: number, usuarioId: number, cambios: { texto?: string | null; visibilidad?: Visibilidad }
): Promise<Marca> {
  const [actual] = await db.select().from(marca)
    .where(and(eq(marca.id, id), eq(marca.usuarioId, usuarioId))).limit(1);
  if (!actual) throw new Error('Esa marca no es tuya.');

  const texto = cambios.texto === undefined ? actual.texto : (cambios.texto?.trim() || null);
  if (actual.tipo === 'nota' && !texto) throw new Error('Una nota necesita texto.');
  if (actual.tipo === 'marcapagina' && (texto || cambios.visibilidad === 'familia')) {
    throw new Error('Un marcapáginas no lleva texto ni se comparte.');
  }
  if (texto && texto.length > MAX_TEXTO) throw new Error('La nota es demasiado larga.');

  const [guardada] = await db.update(marca)
    .set({ texto, visibilidad: cambios.visibilidad ?? actual.visibilidad })
    .where(and(eq(marca.id, id), eq(marca.usuarioId, usuarioId)))
    .returning();

  return guardada;
}

export async function borrarMarca(id: number, usuarioId: number): Promise<void> {
  // El `usuarioId` va en el WHERE y no en una comprobación previa: así no hay
  // ventana entre leer y borrar, y una marca ajena simplemente no coincide.
  const borradas = await db.delete(marca)
    .where(and(eq(marca.id, id), eq(marca.usuarioId, usuarioId)))
    .returning({ id: marca.id });

  if (borradas.length === 0) throw new Error('Esa marca no es tuya.');
}
