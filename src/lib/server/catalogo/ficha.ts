import { eq, asc, and, inArray, isNull, sql } from 'drizzle-orm';
import { db } from '../db';
import {
  obra, obraAutor, autor, edicion, ejemplar, sitio, localizacion, prestamo, usuario,
  tag, edicionTag
} from '../db/schema';
import type { FormatoEjemplar } from '../calibre/leer-metadata';

export type EjemplarFicha = {
  id: number;
  edicionId: number;
  tipo: 'fisico' | 'digital';
  estado: 'disponible' | 'prestado';
  propietarioId: number;
  sitioNombre: string | null;
  /**
   * En qué casa está el sitio. Null si el ejemplar no tiene sitio — y siempre
   * en los digitales, que `ejemplar_digital_ck` obliga a no tenerlo.
   *
   * Va junto al sitio y no en su lugar: «estante 3» solo no alcanza para ir a
   * buscarlo, porque los nombres de sitio se repiten entre localizaciones. Es
   * el mismo motivo por el que existe `porLocalizacion` en `$lib/localizaciones`.
   */
  localizacionNombre: string | null;
  /**
   * Por qué existe ESTA copia y no la de al lado.
   *
   * Escanear un ISBN repetido la EXIGE —«Para agregar otra copia, explicá por
   * qué», con el campo `required`— y hasta ahora la ficha no la traía, así que
   * el sistema pedía justo el dato que distingue una copia de otra y después lo
   * escondía: dos renglones «FÍSICO · DISPONIBLE» idénticos y a elegir a ciegas.
   */
  notaEjemplar: string | null;
  /**
   * Dado de baja, y cuándo. La ficha SÍ los muestra —apagados y sin acciones—
   * porque son los que tienen préstamos: esconderlos dejaría «Quién lo tuvo»
   * sin ninguna puerta, que es la razón de retirarlos en vez de borrarlos.
   */
  retiradoEn: Date | null;
  formatos: FormatoEjemplar[] | null;
  // A quién está prestado ahora mismo, o null si está disponible. La ficha es
  // la pantalla donde se confirma un préstamo recién hecho, así que necesita
  // mostrar el destinatario, no solo el chip "Prestado".
  prestadoA: string | null;
};

export type AutorFicha = { id: number; nombre: string };

/**
 * Una etiqueta de Calibre, cruda. No hay entidad «género» todavía: acá
 * conviven «Novela» con «Verificados» y con `prose_contemporary`. La curaduría
 * es trabajo aparte; ver el spec de Explorar.
 */
export type EtiquetaFicha = { id: number; nombre: string };

export type EdicionFicha = {
  id: number;
  titulo: string;
  idioma: string;
  anio: number | null;
  editorial: string | null;
  /** Da el grosor del lomo y las páginas del progreso. Hoy null en las 1825. */
  paginas: number | null;
  /** Lo necesita el formulario de edición y el «buscar datos por el ISBN». */
  isbn13: string | null;
  /**
   * De dónde salieron los metadatos. `scan-sin-metadata` marca una ficha MÍNIMA:
   * se escaneó el ISBN, ningún proveedor contestó, y quedó con el ISBN por título.
   * La ficha lo usa para ofrecer «Buscar los datos» en vez de dejar el hueco.
   */
  fuenteMetadatos: string | null;
  sinopsis: string | null;
  /**
   * Si hay portada. Deliberadamente un booleano y no `portadaRuta`: la ruta
   * es del sistema de ficheros del servidor y no tiene por qué salir al
   * cliente. La página solo necesita saber si emitir el `<img>` o no.
   */
  tienePortada: boolean;
  etiquetas: EtiquetaFicha[];
  ejemplares: EjemplarFicha[];
};

export type Ficha = {
  obraId: number;
  titulo: string;
  // Alfabético, no de autoría: tanto el lector de Calibre como la búsqueda
  // agregan autores ordenados, así que aquí tampoco hay "el" autor principal.
  //
  // Con id, no solo el nombre: la ficha enlaza cada autor a su faceta de
  // Explorar, y volver a buscarlo por texto sería ambiguo entre homónimos.
  autores: AutorFicha[];
  ediciones: EdicionFicha[];
};

/** Lectura compuesta de una obra para la ficha: obra + autores + ediciones + ejemplares. */
export async function obtenerFicha(obraId: number): Promise<Ficha | null> {
  const [o] = await db.select().from(obra).where(eq(obra.id, obraId)).limit(1);
  if (!o) return null;

  const filasAutores = await db
    .select({ id: autor.id, nombre: autor.nombre })
    .from(obraAutor)
    .innerJoin(autor, eq(autor.id, obraAutor.autorId))
    .where(eq(obraAutor.obraId, obraId))
    .orderBy(asc(autor.nombre));

  const ediciones = await db
    .select({
      id: edicion.id,
      titulo: edicion.titulo,
      idioma: edicion.idioma,
      anio: edicion.anio,
      editorial: edicion.editorial,
      paginas: edicion.paginas,
      isbn13: edicion.isbn13,
      fuenteMetadatos: edicion.fuenteMetadatos,
      sinopsis: edicion.sinopsis,
      tienePortada: sql<boolean>`${edicion.portadaRuta} is not null or ${edicion.portadaExternaRuta} is not null`
    })
    .from(edicion)
    .where(eq(edicion.obraId, obraId))
    .orderBy(asc(edicion.idioma), asc(edicion.titulo));

  const edicionIds = ediciones.map((e) => e.id);
  const ejemplares = edicionIds.length
    ? await db
        .select({
          id: ejemplar.id,
          edicionId: ejemplar.edicionId,
          tipo: ejemplar.tipo,
          estado: ejemplar.estado,
          propietarioId: ejemplar.propietarioId,
          sitioNombre: sitio.nombre,
          localizacionNombre: localizacion.nombre,
          notaEjemplar: ejemplar.notaEjemplar,
          retiradoEn: ejemplar.retiradoEn,
          formatos: ejemplar.formatos,
          // prestamo_destinatario_ck exige a_usuario_id IS NOT NULL OR
          // a_texto IS NOT NULL — un "o" inclusivo, no una exclusión: un
          // préstamo puede legítimamente tener las dos columnas cargadas, y
          // ni el CHECK ni prestar() lo impiden. Cuando pasa eso, el mapeo
          // de abajo (prestadoAUsuario ?? ej.prestadoA) hace ganar el
          // nombre del miembro por sobre el texto libre.
          prestadoA: prestamo.aTexto,
          prestadoAUsuario: usuario.nombre
        })
        .from(ejemplar)
        .leftJoin(sitio, eq(sitio.id, ejemplar.sitioId))
        // Encadenado al anterior y también `left`: sin sitio no hay
        // localización, y el ejemplar tiene que salir igual.
        .leftJoin(localizacion, eq(localizacion.id, sitio.localizacionId))
        .leftJoin(prestamo, and(eq(prestamo.ejemplarId, ejemplar.id), isNull(prestamo.hasta)))
        .leftJoin(usuario, eq(usuario.id, prestamo.aUsuarioId))
        .where(inArray(ejemplar.edicionId, edicionIds))
    : [];

  // Una sola consulta para todas las ediciones de la obra, repartida en
  // memoria: son dos o tres ediciones, no vale la pena una consulta por cada
  // una. El orden alfabético lo fija el SQL, no la plantilla.
  const etiquetas = edicionIds.length
    ? await db
        .select({ edicionId: edicionTag.edicionId, id: tag.id, nombre: tag.nombre })
        .from(edicionTag)
        .innerJoin(tag, eq(tag.id, edicionTag.tagId))
        .where(inArray(edicionTag.edicionId, edicionIds))
        .orderBy(asc(tag.nombre))
    : [];

  return {
    obraId: o.id,
    titulo: o.tituloCanonico,
    autores: filasAutores,
    ediciones: ediciones.map((e) => ({
      ...e,
      etiquetas: etiquetas
        .filter((t) => t.edicionId === e.id)
        .map(({ id, nombre }) => ({ id, nombre })),
      ejemplares: ejemplares
        .filter((ej) => ej.edicionId === e.id)
        .map(({ prestadoAUsuario, ...ej }) => ({ ...ej, prestadoA: prestadoAUsuario ?? ej.prestadoA }))
    }))
  };
}
