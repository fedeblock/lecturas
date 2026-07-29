import { normalizarAutor, normalizarTitulo } from '../catalogo/normalizar';
import type { ClienteGoodreads, RespuestaGoodreads } from './cliente';

export type ViaGoodreads = 'calibre' | 'isbn' | 'asin' | 'titulo-autor';

export type EdicionParaEmparejar = {
  id: number;
  titulo: string;
  isbn13: string | null;
  asin: string | null;
  goodreadsId: string | null;
  autores: string[];
};

export type Emparejamiento = {
  edicionId: number;
  legacyId: string;
  workId: string | null;
  via: ViaGoodreads;
};

/**
 * Un ASIN de Amazon: diez alfanuméricos en mayúscula. Los libros suelen
 * empezar con B, pero no siempre, así que no se exige.
 *
 * Hace falta validar porque Calibre acepta cualquier texto en `identifiers`, y
 * los cinco tipos que leemos ('amazon', 'amazon_es', 'mobi-asin', 'asin',
 * 'oasin') en una biblioteca real guardan también ISBN-10, fragmentos de URL
 * y notas escritas a mano. Sin este filtro, cualquiera de esas cadenas se le
 * pasaba al autocompletado y su primer resultado se aceptaba como
 * emparejamiento autoritativo, sin pasar por el guardia de confianza.
 */
const ASIN = /^[A-Z0-9]{10}$/;

/** Un legacyId de Goodreads es un entero. Lo demás no se consulta. */
const LEGACY_ID = /^\d+$/;

/** Cuanto más alto, más fiable el identificador que trae la edición. */
export function fuerzaDeIdentificador(e: EdicionParaEmparejar): number {
  if (idGoodreadsUtil(e.goodreadsId)) return 3;
  if (e.isbn13) return 2;
  if (asinUtil(e.asin)) return 1;
  return 0;
}

/** El id de Goodreads de Calibre, si tiene la forma de uno. */
export function idGoodreadsUtil(valor: string | null): string | null {
  const limpio = valor?.trim();
  return limpio && LEGACY_ID.test(limpio) ? limpio : null;
}

/**
 * El ASIN, si lo tiene forma.
 *
 * El filtro es solo el largo y el alfabeto, y con eso alcanza. Medido sobre los
 * 151 identificadores de esta biblioteca que no tienen ISBN al lado: 122 son
 * ASIN de verdad, **29 son UUID de 36 caracteres** que `mobi-asin` guarda como
 * GUID interno de Kindle, y 2 tienen diez dígitos.
 *
 * Los 29 UUID son justo el caso que importaba: sin este filtro se le pasaban al
 * autocompletado y su primer resultado se aceptaba como emparejamiento
 * autoritativo, sin pasar por el guardia de confianza.
 *
 * Los de diez dígitos se aceptan a propósito: para un libro impreso el ASIN de
 * Amazon ES el ISBN-10, y el autocompletado los resuelve igual que un ISBN.
 * Descartarlos habría perdido dos libros a cambio de nada.
 */
export function asinUtil(valor: string | null): string | null {
  const limpio = valor?.trim().toUpperCase();
  return limpio && ASIN.test(limpio) ? limpio : null;
}

/**
 * La edición que representa a la obra frente a Goodreads. Se elige una sola
 * porque la valoración y los géneros son de nivel «work»: consultar las tres
 * ediciones de una obra haría tres llamadas y podría mostrar tres
 * valoraciones distintas del mismo libro.
 *
 * Efecto secundario buscado: al preferir la que tiene identificador, si esa es
 * la edición española, la descripción viene en español.
 */
export function edicionDeReferencia(
  ediciones: EdicionParaEmparejar[]
): EdicionParaEmparejar | null {
  if (ediciones.length === 0) return null;
  return [...ediciones].sort(
    (a, b) => fuerzaDeIdentificador(b) - fuerzaDeIdentificador(a) || a.id - b.id
  )[0];
}

/**
 * El guardia del emparejamiento por texto. Exige LAS DOS cosas: que el título
 * normalizado coincida exactamente y que alguno de los autores locales
 * coincida con el que devolvió Goodreads.
 *
 * Es deliberadamente estricto. Sobre la muestra medida acepta los 11 aciertos
 * y rechaza el único fallo — «El Invencible» de «Stanislav Lem», con el
 * apellido mal escrito en los datos locales. Un emparejamiento dudoso pega una
 * valoración ajena a un libro, que es peor que no mostrar nada.
 *
 * No se aplica cuando el emparejamiento salió de un ISBN, un ASIN válido o un
 * id de Goodreads: esos identifican la edición y no necesitan que el título
 * calce.
 */
export function coincideConConfianza(
  local: { titulo: string; autores: string[] },
  remoto: { tituloDesnudo: string; autor: string | null }
): boolean {
  if (!remoto.autor || local.autores.length === 0) return false;
  if (normalizarTitulo(local.titulo) !== normalizarTitulo(remoto.tituloDesnudo)) return false;

  const autorRemoto = normalizarAutor(remoto.autor);
  return local.autores.some((a) => normalizarAutor(a) === autorRemoto);
}

/**
 * La cascada, hasta el primer acierto: id de Goodreads → ISBN → ASIN →
 * título + primer autor. Los tres primeros vienen de identificadores que
 * Calibre ya tenía; el último es el único que necesita el guardia.
 *
 * `saltarCalibre` deja repetir la cascada ignorando el id de Goodreads local.
 * Existe porque ese id corta la cascada sin consultar nada: si está mal —y son
 * 13 ids escritos a mano, los más propensos a estarlo— la obra se quedaba sin
 * bloque para siempre, reintentando el mismo id condenado y culpando a
 * Goodreads en `ultimo_error`, con el ISBN de la edición sin probar nunca.
 *
 * Devuelve `fallo` cuando Goodreads no contestó, para que quien llama lo
 * distinga de «no hay coincidencia» y aplique el reintento correcto.
 */
export async function emparejarObra(
  ediciones: EdicionParaEmparejar[],
  cliente: ClienteGoodreads,
  opciones: { saltarCalibre?: boolean } = {}
): Promise<RespuestaGoodreads<Emparejamiento>> {
  const e = edicionDeReferencia(ediciones);
  if (!e) return { estado: 'vacio' };

  const idCalibre = opciones.saltarCalibre ? null : idGoodreadsUtil(e.goodreadsId);
  if (idCalibre) {
    return {
      estado: 'ok',
      datos: { edicionId: e.id, legacyId: idCalibre, workId: null, via: 'calibre' }
    };
  }

  const porIdentificador: [string | null, ViaGoodreads][] = [
    [e.isbn13, 'isbn'],
    [asinUtil(e.asin), 'asin']
  ];

  for (const [valor, via] of porIdentificador) {
    if (!valor) continue;
    const respuesta = await cliente.autocompletar(valor);
    // Un fallo de red corta acá: seguir con el término siguiente convertiría
    // «Goodreads no contesta» en «este libro no está», que es justo la
    // confusión que hay que evitar.
    if (respuesta.estado === 'fallo') return respuesta;
    if (respuesta.estado === 'ok') {
      return {
        estado: 'ok',
        datos: {
          edicionId: e.id,
          legacyId: respuesta.datos.legacyId,
          workId: respuesta.datos.workId,
          via
        }
      };
    }
  }

  if (e.autores.length === 0) return { estado: 'vacio' };

  const respuesta = await cliente.autocompletar(`${e.titulo} ${e.autores[0]}`);
  if (respuesta.estado !== 'ok') return respuesta;
  if (!coincideConConfianza(e, respuesta.datos)) return { estado: 'vacio' };

  return {
    estado: 'ok',
    datos: {
      edicionId: e.id,
      legacyId: respuesta.datos.legacyId,
      workId: respuesta.datos.workId,
      via: 'titulo-autor'
    }
  };
}
