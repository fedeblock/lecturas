import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { db } from '../db';
import { marca, ejemplar, type Marca, type TipoMarca, type Visibilidad } from '../db/schema';
import { esLegible, formatoParaLeer } from '../../lector/formatos';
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
  /** De qué capítulo salió. El lector lo tiene en cada `relocate`. */
  capitulo?: string | null;
  /** Lo que se veía al guardar la página. Solo para el marcapáginas. */
  extractoPagina?: string | null;
  visibilidad?: Visibilidad;
};

/** El rótulo de un capítulo es corto por naturaleza; el tope es contra un cuerpo hostil. */
const MAX_CAPITULO = 300;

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

/**
 * Lo que una tarjeta de libro necesita del lector: qué ejemplar abrir y cuántas
 * marcas hay.
 *
 * Para un puñado de ediciones a la vez —lo que muestra una pantalla— y no una
 * consulta por tarjeta.
 *
 * Las ediciones que el lector no abre **no aparecen en el mapa**: un libro solo
 * físico, o solo en PDF, no tiene «Leer», y devolver una fila con nulos
 * obligaría a cada pantalla a distinguirlo. Ausente es más claro.
 */
export async function resumenLectorPorEdicion(
  usuarioId: number,
  edicionIds: number[]
): Promise<Map<number, { ejemplarId: number; formato: string; marcas: number }>> {
  const salida = new Map<number, { ejemplarId: number; formato: string; marcas: number }>();
  if (edicionIds.length === 0) return salida;

  const ejemplares = await db
    .select({ id: ejemplar.id, edicionId: ejemplar.edicionId, formatos: ejemplar.formatos })
    .from(ejemplar)
    .where(and(eq(ejemplar.tipo, 'digital'), inArray(ejemplar.edicionId, edicionIds)))
    // Por id, para que con dos ejemplares digitales de la misma edición gane
    // siempre el mismo: la posición y las marcas se guardan por formato, y una
    // elección que cambiara sola abriría el libro en otro sitio.
    .orderBy(asc(ejemplar.id));

  for (const e of ejemplares) {
    if (salida.has(e.edicionId)) continue;
    const elegido = formatoParaLeer(e.formatos);
    if (elegido) {
      salida.set(e.edicionId, {
        ejemplarId: e.id,
        formato: elegido.formato.toUpperCase(),
        marcas: 0
      });
    }
  }

  if (salida.size === 0) return salida;

  // El conteo va por (edición, formato) y no por edición a secas: el riel
  // muestra las del formato que el lector abre, así que si el número contara
  // también las del MOBI no coincidiría con lo que se ve al llegar.
  const conteos = await db
    .select({
      edicionId: marca.edicionId,
      formato: marca.formato,
      cuantas: sql<number>`count(*)::int`
    })
    .from(marca)
    .where(and(eq(marca.usuarioId, usuarioId), inArray(marca.edicionId, [...salida.keys()])))
    .groupBy(marca.edicionId, marca.formato);

  for (const c of conteos) {
    const fila = salida.get(c.edicionId);
    if (fila && fila.formato === c.formato) fila.marcas = c.cuantas;
  }

  return salida;
}

/**
 * Cuántas marcas tiene CADA ejemplar digital, por su propio formato.
 *
 * `resumenLectorPorEdicion` sirve a una tarjeta, que muestra un libro y por
 * tanto un solo número: para eso elige un ejemplar por edición y descarta los
 * demás. La ficha de obra no es eso — lista todos los ejemplares, y cada uno
 * tiene su «Leer» — así que necesita el conteo de cada uno.
 *
 * Sin esta función las marcas de un segundo ejemplar digital quedaban
 * INALCANZABLES: se guardan por (edición, formato), y si la edición tenía un
 * EPUB y un MOBI, quien subrayaba en el MOBI no volvía a ver ese contador en
 * ninguna pantalla. El comentario que justificaba descartarlos decía que el
 * contador «saldría repetido», y era falso: al ir por formato, el segundo
 * ejemplar muestra un número DISTINTO, no el mismo dos veces.
 */
export async function marcasPorEjemplar(
  usuarioId: number,
  ejemplares: { id: number; edicionId: number; formatos: unknown }[]
): Promise<Map<number, number>> {
  const salida = new Map<number, number>();

  // Solo los que el lector abre: un ejemplar solo-PDF no tiene marcas posibles
  // y preguntarlo sería una fila más en el `in`.
  const abribles = ejemplares
    .map((e) => ({ ...e, elegido: formatoParaLeer(e.formatos as never) }))
    .filter((e) => e.elegido);
  if (abribles.length === 0) return salida;

  const conteos = await db
    .select({
      edicionId: marca.edicionId,
      formato: marca.formato,
      cuantas: sql<number>`count(*)::int`
    })
    .from(marca)
    .where(and(
      eq(marca.usuarioId, usuarioId),
      inArray(marca.edicionId, [...new Set(abribles.map((e) => e.edicionId))])
    ))
    .groupBy(marca.edicionId, marca.formato);

  for (const e of abribles) {
    const formato = e.elegido!.formato.toUpperCase();
    const fila = conteos.find((c) => c.edicionId === e.edicionId && c.formato === formato);
    if (fila) salida.set(e.id, fila.cuantas);
  }

  return salida;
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
  const capitulo = nueva.capitulo?.trim().slice(0, MAX_CAPITULO) || null;
  // Solo el marcapáginas lo lleva, y se descarta en silencio en los demás en vez
  // de fallar: es la misma decisión que la visibilidad de más abajo. Un
  // subrayado ya tiene lo que se seleccionó, que es más preciso que la página.
  const extractoPagina =
    tipo === 'marcapagina'
      ? nueva.extractoPagina?.trim().slice(0, MAX_EXTRACTO) || null
      : null;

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
    .values({
      usuarioId, edicionId, formato, tipo, cfi, fraccion,
      extracto, texto, capitulo, extractoPagina, visibilidad
    })
    .onConflictDoUpdate({
      target: [marca.usuarioId, marca.edicionId, marca.formato, marca.cfi],
      // Las dos columnas nuevas van también acá: sin ellas, volver a marcar el
      // mismo sitio dejaría el capítulo de la vez anterior sobre una marca que
      // acaba de decir otra cosa.
      set: { tipo, fraccion, extracto, texto, capitulo, extractoPagina, visibilidad }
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

/**
 * Corrige el texto de una nota ya escrita.
 *
 * Hasta ahora era imposible: un error de tipeo obligaba a borrar la nota y
 * volver a acertarle al mismo rango del libro, que es lo más difícil de repetir
 * de toda la pantalla. Es la mitad que faltaba de subrayar en digital, junto con
 * copiar la cita.
 *
 * **Solo el texto.** El CFI, el extracto y el capítulo son dónde y qué se
 * anotó: eso no se edita, se vuelve a marcar.
 *
 * El `usuarioId` y el `tipo` van en el WHERE y no en una comprobación previa,
 * por lo mismo que en `borrarMarca`: así no hay ventana entre leer y escribir, y
 * una nota ajena —o un marcapáginas, que no puede llevar texto— simplemente no
 * coincide. Sin el `tipo` en el WHERE, escribirle texto a un marcapáginas
 * chocaría contra `marca_marcapagina_ck` y saldría un error crudo de Postgres.
 *
 * No llama a `asumirLeyendo`: la lectura ya se abrió cuando se creó la nota.
 */
export async function editarNota(
  id: number, usuarioId: number, texto: string
): Promise<Marca> {
  const limpio = texto.trim();
  // Antes que el motor, para que la negativa esté redactada: `marca_nota_ck`
  // diría lo mismo en el idioma de Postgres.
  if (!limpio) throw new Error('Una nota necesita texto.');
  if (limpio.length > MAX_TEXTO) throw new Error('La nota es demasiado larga.');

  const [editada] = await db.update(marca)
    .set({ texto: limpio })
    .where(and(eq(marca.id, id), eq(marca.usuarioId, usuarioId), eq(marca.tipo, 'nota')))
    .returning();

  if (!editada) throw new Error('Esa nota no es tuya.');
  return editada;
}

export async function borrarMarca(id: number, usuarioId: number): Promise<void> {
  // El `usuarioId` va en el WHERE y no en una comprobación previa: así no hay
  // ventana entre leer y borrar, y una marca ajena simplemente no coincide.
  const borradas = await db.delete(marca)
    .where(and(eq(marca.id, id), eq(marca.usuarioId, usuarioId)))
    .returning({ id: marca.id });

  if (borradas.length === 0) throw new Error('Esa marca no es tuya.');
}
