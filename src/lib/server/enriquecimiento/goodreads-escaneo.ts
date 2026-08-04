import { codigoDeNombreDeIdioma } from '../catalogo/idiomas';
import { normalizarIsbn } from '../catalogo/normalizar';
import { crearClienteGoodreads, type ClienteGoodreads } from '../goodreads/cliente';
import { esUrlPortadaExternaPermitida } from './portadas';
import type { ResultadoEnriquecimiento } from './tipos';

/**
 * Está desactivado cuando lo dice el entorno; se puede forzar en pruebas.
 *
 * Se repiten las dos líneas de `recepcion.ts` en vez de importarlas de ahí:
 * ese módulo arrastra la capa de base de datos, y este cuelga de `buscar.ts`,
 * que a su vez cuelga de la acción de `/escanear`.
 */
function estaDesactivado(explicito?: boolean): boolean {
  return explicito ?? process.env.GOODREADS_DESACTIVADO === '1';
}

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
 * del catálogo sin decir de dónde salió.
 *
 * El idioma SÍ se lee. Antes se fijaba en `spa` para todo libro, con la excusa
 * de que Goodreads lo publica como nombre («Spanish; Castilian») y no como el
 * código de tres letras que guarda el catálogo. Eso no era una convención sino
 * una mentira con consecuencias: `resolver` empareja ediciones por (título,
 * autor, IDIOMA), y `normalizarTitulo` pliega los acentos, así que escanear un
 * «Dracula» inglés con un «Drácula» español ya en el catálogo coincidía en los
 * tres campos, se archivaba como copia de la edición española y `altaLibro`
 * descartaba el ISBN escaneado en silencio, para siempre. El nombre ya venía
 * en la respuesta y se tiraba; ahora se traduce, y lo que no se reconoce se
 * declara `und` en vez de inventar español.
 *
 * Respeta `GOODREADS_DESACTIVADO`, que apaga TODA salida a Goodreads y no solo
 * el refresco del bloque de la ficha. Es el mismo endpoint y el mismo
 * Cloudflare: vaciar la cola de enriquecimiento puede hacer una petición por
 * ISBN pendiente, y si eso dispara un límite de tasa el que se degrada es el
 * bloque «En Goodreads». La escotilla tiene que cerrar las dos puertas.
 */
export async function buscarGoodreadsPorIsbn(
  bruto: string,
  cliente: ClienteGoodreads = crearClienteGoodreads(),
  desactivado?: boolean
): Promise<ResultadoEnriquecimiento | null> {
  if (estaDesactivado(desactivado)) return null;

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
      idioma: codigoDeNombreDeIdioma(detalle.datos.idiomaNombre),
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
