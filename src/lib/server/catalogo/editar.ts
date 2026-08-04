import { and, eq, sql } from 'drizzle-orm';
import { db } from '../db';
import { edicion, obra, obraAutor, autor } from '../db/schema';
import { normalizarTitulo, normalizarAutor, normalizarIsbn } from './normalizar';

export type CamposEdicion = {
  titulo: string;
  autores: string[];
  editorial?: string | null;
  anio?: number | null;
  paginas?: number | null;
  isbn?: string | null;
  idioma?: string;
  sinopsis?: string | null;
};

export type EstadoEdicion = {
  /** Tiene al menos un ejemplar físico: es lo que habilita la edición. */
  editable: boolean;
  /**
   * Además la respalda Calibre. La ficha lo avisa porque la próxima
   * sincronización va a pisar lo editado: `aporta()` devuelve verdadero cuando
   * Calibre trae un valor y difiere del guardado.
   */
  respaldadaPorCalibre: boolean;
};

/**
 * Si una edición se puede editar desde la ficha, y si hacerlo tiene
 * consecuencias.
 *
 * La regla es «tiene un ejemplar físico», no «es un libro físico»: una edición
 * puede tener las dos cosas, y es justamente ese caso el que hay que avisar.
 */
export async function estadoEdicion(edicionId: number): Promise<EstadoEdicion> {
  const filas = await db.execute(sql`
    select
      bool_or(ej.tipo = 'fisico')            as fisico,
      bool_or(ej.calibre_book_id is not null) as calibre
    from ejemplar ej where ej.edicion_id = ${edicionId}
  `);
  const f = filas[0];
  return {
    editable: f?.fisico === true,
    respaldadaPorCalibre: f?.calibre === true
  };
}

function limpio(valor: string | null | undefined): string | null {
  const v = valor?.trim();
  return v ? v : null;
}

function entero(valor: number | null | undefined): number | null {
  return typeof valor === 'number' && Number.isInteger(valor) && valor > 0 ? valor : null;
}

/**
 * Edita los datos bibliográficos de una edición con ejemplar físico.
 *
 * Cualquier miembro de la localización puede hacerlo: el catálogo es compartido y
 * corregir un título mal escaneado no es una decisión de propiedad. Lo que
 * sigue atado al dueño del ejemplar es el préstamo y el sitio.
 *
 * **`edicion.portadaRuta` no se toca acá ni en ninguna parte de este módulo.**
 * Esa columna es de la biblioteca de Calibre; una portada propia va a
 * `portada_externa_ruta`.
 */
export async function editarEdicion(edicionId: number, campos: CamposEdicion): Promise<void> {
  const { editable } = await estadoEdicion(edicionId);
  if (!editable) {
    throw new Error('Solo se pueden editar las fichas de libros con un ejemplar físico.');
  }

  const titulo = campos.titulo.trim();
  if (!titulo) throw new Error('El libro necesita un título.');

  const [fila] = await db.select({ obraId: edicion.obraId })
    .from(edicion).where(eq(edicion.id, edicionId)).limit(1);
  if (!fila) throw new Error('Esa edición no existe.');

  // `titulo_norm` no es decorativa: de ella dependen el resolvedor de
  // duplicados y el índice A-Z de Explorar. Si se queda con el título viejo,
  // el libro se archiva bajo una letra que ya no le corresponde.
  await db.update(edicion).set({
    titulo,
    tituloNorm: normalizarTitulo(titulo),
    editorial: limpio(campos.editorial),
    anio: entero(campos.anio),
    paginas: entero(campos.paginas),
    isbn13: normalizarIsbn(campos.isbn ?? null),
    sinopsis: limpio(campos.sinopsis),
    ...(campos.idioma ? { idioma: campos.idioma } : {}),
    // La ficha deja de ser MÍNIMA en cuanto una persona la escribe, y esto no es
    // cosmético: `procesarUno` del enriquecimiento pisa título, autores, editorial,
    // año y sinopsis de cualquier edición cuya fuente siga siendo
    // `scan-sin-metadata`. Sin esta línea, corregir a mano el título de un libro
    // escaneado sin datos funcionaba… hasta que el cron de la noche lo reemplazaba
    // por el del proveedor, en silencio y días después. Trabajo humano borrado por
    // una tarea de fondo, que es lo que el esquema evita en otras partes con
    // `onDelete: 'restrict'`.
    //
    // Y el enriquecimiento lo entiende sin cambios: su guarda es
    // `fuente !== 'scan-sin-metadata'`, así que cierra el trabajo con «la edición ya
    // no es una ficha mínima», que es exactamente lo que pasó.
    fuenteMetadatos: 'manual',
    actualizado: new Date()
  }).where(eq(edicion.id, edicionId));

  await reemplazarAutores(fila.obraId, campos.autores);

  // El título canónico de la obra se actualiza SOLO si es su única edición.
  // Con varias, ese título es de la obra y no de una de ellas: cambiarlo desde
  // una sería decidir por las otras.
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` })
    .from(edicion).where(eq(edicion.obraId, fila.obraId));
  if (Number(n) === 1) {
    await db.update(obra)
      .set({ tituloCanonico: titulo, tituloNorm: normalizarTitulo(titulo) })
      .where(eq(obra.id, fila.obraId));
  }

  await refrescarAutoresTexto(fila.obraId);
}

/** Deja `obra_autor` con exactamente estos autores, en este orden. */
async function reemplazarAutores(obraId: number, nombres: string[]): Promise<void> {
  const limpios = nombres.map((n) => n.trim()).filter(Boolean);

  await db.delete(obraAutor).where(eq(obraAutor.obraId, obraId));

  for (const [orden, nombre] of limpios.entries()) {
    const norm = normalizarAutor(nombre);
    // El normalizado decide la identidad, igual que en el alta: «J. L. Borges»
    // escrito dos veces con distinta caja es el mismo autor.
    const [a] = await db.insert(autor)
      .values({ nombre, nombreNorm: norm })
      .onConflictDoUpdate({ target: autor.nombreNorm, set: { nombreNorm: norm } })
      .returning();
    await db.insert(obraAutor)
      .values({ obraId, autorId: a.id, orden })
      .onConflictDoNothing();
  }
}

/**
 * Reescribe `edicion.autores_texto` de TODAS las ediciones de la obra.
 *
 * Es el desnormalizado que alimenta la columna generada `busqueda`, y su
 * docblock en el esquema ya avisaba: «si algún día aparece un tercero [que
 * cree o modifique ediciones], tiene que escribirla también, o ese libro entra
 * al catálogo sin autores buscables». Este módulo es ese tercero.
 *
 * Va sobre todas las ediciones de la obra y no solo la editada, porque los
 * autores cuelgan de la obra: cambiarlos afecta a sus traducciones también.
 */
async function refrescarAutoresTexto(obraId: number): Promise<void> {
  await db.execute(sql`
    update edicion e
    set autores_texto = coalesce((
      select string_agg(a.nombre, ', ' order by oa.orden, a.nombre)
      from obra_autor oa join autor a on a.id = oa.autor_id
      where oa.obra_id = e.obra_id
    ), '')
    where e.obra_id = ${obraId}
  `);
}

/** Guarda la ruta de una portada propia. Nunca escribe `portadaRuta`. */
export async function ponerPortadaExterna(edicionId: number, nombre: string): Promise<void> {
  const { editable } = await estadoEdicion(edicionId);
  if (!editable) throw new Error('Solo se puede cambiar la portada de un libro con ejemplar físico.');
  await db.update(edicion)
    .set({ portadaExternaRuta: nombre, actualizado: new Date() })
    .where(eq(edicion.id, edicionId));
}

/** El ISBN guardado de una edición, para poder pedirle datos al proveedor. */
export async function isbnDe(edicionId: number): Promise<string | null> {
  const [fila] = await db.select({ isbn: edicion.isbn13 })
    .from(edicion).where(and(eq(edicion.id, edicionId))).limit(1);
  return fila?.isbn ?? null;
}

/**
 * Aplica una propuesta de un proveedor SIN borrar lo que la propuesta no trae.
 *
 * `editarEdicion` es sobrescritura total, y tiene que serlo: es la misma
 * función que usa el formulario de «Editar ficha», donde vaciar el año
 * significa vaciar el año. Pero una propuesta no es un formulario. Cuando
 * Goodreads —que por diseño solo aporta título, autor y portada— contesta
 * sobre una edición que ya tenía año 1998 y 512 páginas, el panel muestra
 * «Año —» y «Páginas —», el botón dice «Reemplazar con estos datos», y
 * confirmarlo dejaba las dos columnas en cero. El usuario apretó un botón para
 * GANAR datos y perdía los que tenía.
 *
 * Acá un nulo de la propuesta significa «esta fuente no lo sabe», no «borralo»:
 * se conserva lo que hubiera. Un `und` de idioma es el mismo caso, por eso
 * tampoco pisa. Lo que la propuesta SÍ trae reemplaza, que es lo que el botón
 * promete.
 *
 * El título no lleva respaldo a propósito: `resultadoDeConfirmacion` ya rechaza
 * una propuesta sin título, así que si llegó hasta acá trae uno.
 */
export async function aplicarPropuestaAEdicion(
  edicionId: number,
  propuesta: CamposEdicion
): Promise<void> {
  const [actual] = await db
    .select({
      editorial: edicion.editorial,
      anio: edicion.anio,
      paginas: edicion.paginas,
      sinopsis: edicion.sinopsis,
      idioma: edicion.idioma,
      autoresTexto: edicion.autoresTexto
    })
    .from(edicion).where(eq(edicion.id, edicionId)).limit(1);
  if (!actual) throw new Error('Esa edición no existe.');

  await editarEdicion(edicionId, {
    ...propuesta,
    editorial: propuesta.editorial ?? actual.editorial,
    anio: propuesta.anio ?? actual.anio,
    paginas: propuesta.paginas ?? actual.paginas,
    sinopsis: propuesta.sinopsis ?? actual.sinopsis,
    // `editarEdicion` ya ignora un idioma vacío; `und` es «no lo sé» dicho por
    // un adaptador que sí preguntó, y merece el mismo trato.
    idioma: propuesta.idioma && propuesta.idioma !== 'und' ? propuesta.idioma : undefined,
    // `reemplazarAutores` borra todas las filas de `obra_autor` antes de
    // reinsertar, así que una propuesta sin autores —Inventaire nunca los trae—
    // dejaba la obra sin ninguno. Los autores cuelgan de la OBRA y afectan a
    // sus traducciones: es el borrado más caro de los cinco.
    autores: propuesta.autores.length > 0
      ? propuesta.autores
      : (actual.autoresTexto?.split(',').map((a) => a.trim()).filter(Boolean) ?? [])
  });
}
