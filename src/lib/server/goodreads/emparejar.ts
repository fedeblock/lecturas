import { normalizarAutor, normalizarTitulo } from '../catalogo/normalizar';
import type { ClienteGoodreads, IdentidadGoodreads } from './cliente';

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

/** Cuanto más alto, más fiable el identificador que trae la edición. */
export function fuerzaDeIdentificador(e: EdicionParaEmparejar): number {
  if (e.goodreadsId) return 3;
  if (e.isbn13) return 2;
  if (e.asin) return 1;
  return 0;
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
 * No se aplica cuando el emparejamiento salió de un ISBN, un ASIN o un id de
 * Goodreads: esos identifican la edición y no necesitan que el título calce.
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
 */
export async function emparejarObra(
  ediciones: EdicionParaEmparejar[],
  cliente: ClienteGoodreads
): Promise<Emparejamiento | null> {
  const e = edicionDeReferencia(ediciones);
  if (!e) return null;

  if (e.goodreadsId) {
    return { edicionId: e.id, legacyId: e.goodreadsId, workId: null, via: 'calibre' };
  }

  const porIdentificador: [string | null, ViaGoodreads][] = [
    [e.isbn13, 'isbn'],
    [e.asin, 'asin']
  ];

  for (const [valor, via] of porIdentificador) {
    if (!valor) continue;
    const identidad = await cliente.autocompletar(valor);
    if (identidad) {
      return { edicionId: e.id, legacyId: identidad.legacyId, workId: identidad.workId, via };
    }
  }

  if (e.autores.length === 0) return null;

  const identidad: IdentidadGoodreads | null =
    await cliente.autocompletar(`${e.titulo} ${e.autores[0]}`);
  if (!identidad) return null;
  if (!coincideConConfianza(e, identidad)) return null;

  return {
    edicionId: e.id,
    legacyId: identidad.legacyId,
    workId: identidad.workId,
    via: 'titulo-autor'
  };
}
