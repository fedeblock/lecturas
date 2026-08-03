import { normalizarIsbn } from '../catalogo/normalizar';
import { crearClienteGoodreads, type ClienteGoodreads } from '../goodreads/cliente';
import { esUrlPortadaExternaPermitida } from './portadas';
import type { ResultadoEnriquecimiento } from './tipos';

/**
 * El último respaldo del escaneo: título, autor y portada de Goodreads.
 *
 * Un `fallo` del servicio se trata como ausencia, AL REVÉS que en
 * `emparejarObra`. Ahí la distinción entre «Goodreads no contesta» y «este
 * libro no está» importa porque decide cuánto dura la fila cacheada. Acá las
 * dos llevan al mismo sitio —la edición mínima con su ISBN y su trabajo en la
 * cola— y quien tiene el libro en la mano no puede hacer nada distinto con la
 * diferencia. Que Goodreads esté caído no puede impedir guardar un ISBN.
 *
 * De lo que Goodreads devuelve se usa solo título, autor y portada. La
 * descripción NO se copia a `edicion.sinopsis`: sigue estando, atribuida, en el
 * bloque «En Goodreads» de la ficha, y copiarla acá la convertiría en un dato
 * del catálogo sin decir de dónde salió. El idioma tampoco se usa: Goodreads lo
 * publica como nombre («Spanish; Castilian»), no como código.
 */
export async function buscarGoodreadsPorIsbn(
  bruto: string,
  cliente: ClienteGoodreads = crearClienteGoodreads()
): Promise<ResultadoEnriquecimiento | null> {
  const isbn = normalizarIsbn(bruto);
  if (!isbn) return null;

  const identidad = await cliente.autocompletar(isbn);
  if (identidad.estado !== 'ok') return null;

  const detalle = await cliente.porLegacyId(identidad.datos.legacyId);
  if (detalle.estado !== 'ok') return null;

  // `autocompletar` es una búsqueda de TEXTO: pedirle un ISBN no garantiza que
  // el libro que conteste sea ese. Sin esta comprobación, un ISBN que Goodreads
  // no conoce puede acabar dando de alta una edición con el título de otro
  // libro, y esa edición ya no se distingue de una buena.
  if (normalizarIsbn(detalle.datos.isbn13) !== isbn) return null;

  const titulo = detalle.datos.titulo.trim();
  if (!titulo) return null;

  // El detalle manda; el autocompletado es el respaldo, porque en la vía de la
  // página el autor llega por referencia y esa referencia puede no resolver.
  const autor = detalle.datos.autor ?? identidad.datos.autor;
  const portadaUrl = detalle.datos.portadaUrl;

  return {
    libro: {
      titulo,
      autores: autor ? [autor] : [],
      idioma: 'spa',
      isbn,
      editorial: null,
      anio: null,
      paginas: null,
      sinopsis: null,
      fuente: 'goodreads'
    },
    portadaUrl: portadaUrl && esUrlPortadaExternaPermitida(portadaUrl) ? portadaUrl : null
  };
}
