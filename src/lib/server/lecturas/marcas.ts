import { and, asc, eq } from 'drizzle-orm';
import { db } from '../db';
import { marca, type Marca, type TipoMarca, type Visibilidad } from '../db/schema';
import { esLegible } from '../../lector/formatos';
import { ultimaLectura, marcarEstado } from './index';

/**
 * Los marcapáginas, subrayados y notas que alguien dejó en un libro.
 *
 * **Hojear no publica, pero subrayar sí.** Pasar páginas y poner un
 * marcapáginas no tocan ninguna `lectura`: pueden ser hojear. Un subrayado o
 * una nota, en cambio, declaran que se está leyendo el libro — ver
 * `asumirLeyendo`, abajo.
 *
 * Ninguna de las dos cosas toca `progresoPct`: eso lo sigue moviendo solo el
 * guardado de posición, y solo sobre una lectura ya abierta en 'leyendo'.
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

  await asumirLeyendo(usuarioId, edicionId, tipo);

  return creada;
}

/**
 * Subrayar o anotar es declarar que estás leyendo el libro. Un marcapáginas no.
 *
 * Cambia lo que decía el spec —«crear una marca no crea ninguna lectura»— y el
 * motivo salió del uso real: pasar páginas puede ser hojear, pero nadie subraya
 * un párrafo de un libro que no está leyendo. Un marcapáginas sí es hojear:
 * «esto lo miro después» es exactamente lo contrario de haber empezado.
 *
 * **Nunca reabre una lectura cerrada**, y eso no es un detalle: es la lección
 * que ya está escrita en `escribirNota`. Reabrir con `marcarEstado` le borra el
 * `fin` a una lectura terminada, y antes de esa corrección era «la segunda
 * puerta al duplicado de lecturas». Volver a un libro terminado para sacar una
 * cita es un caso corriente y no debe desmarcarlo.
 *
 * Solo actúa en los dos casos donde «asumir leyendo» significa algo: cuando no
 * hay ninguna lectura, y cuando la que hay está abierta en 'pendiente' —que es
 * «quiero leerlo», y subrayarlo dice que ya no.
 */
async function asumirLeyendo(usuarioId: number, edicionId: number, tipo: TipoMarca) {
  if (tipo === 'marcapagina') return;

  const ultima = await ultimaLectura(usuarioId, edicionId);
  if (!ultima || (ultima.fin === null && ultima.estado === 'pendiente')) {
    await marcarEstado(usuarioId, edicionId, 'leyendo');
  }
}

export async function borrarMarca(id: number, usuarioId: number): Promise<void> {
  // El `usuarioId` va en el WHERE y no en una comprobación previa: así no hay
  // ventana entre leer y borrar, y una marca ajena simplemente no coincide.
  const borradas = await db.delete(marca)
    .where(and(eq(marca.id, id), eq(marca.usuarioId, usuarioId)))
    .returning({ id: marca.id });

  if (borradas.length === 0) throw new Error('Esa marca no es tuya.');
}
