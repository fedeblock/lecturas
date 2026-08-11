/*
 * i18n-resuelto: los rótulos de este módulo NO son interfaz.
 *
 * «identidad bibliográfica», «datos editoriales» y compañía se escriben DENTRO
 * del texto que se manda a embeddings: traducirlos cambiaría el índice
 * semántico y dejaría de encontrar lo ya indexado. El `Intl.Segmenter('es')`
 * de más abajo va por lo mismo: parte el texto de los LIBROS, no la interfaz.
 */
import { createHash } from 'node:crypto';

export const MAX_PALABRAS_SINOPSIS = 320;
export const SOLAPAMIENTO_PALABRAS = 40;
export const VERSION_FRAGMENTOS = 'chunks=v1';

export type DatosSemanticosEdicion = {
  titulo: string;
  autores: string[];
  idioma: string;
  isbn13: string | null;
  editorial: string | null;
  anio: number | null;
  paginas: number | null;
  sinopsis: string | null;
  tags: string[];
  generos: string[];
  serie: string | null;
  serieNumero: string | null;
};

export type TipoFragmento = 'identidad' | 'temas' | 'editorial' | 'sinopsis';

export type FragmentoPreparado = {
  tipo: TipoFragmento;
  indice: number;
  idioma: string;
  texto: string;
  huella: string;
};

type UnidadSinopsis = { texto: string; palabras: number; separador: string };

const palabras = (texto: string) => texto.trim().split(/\s+/).filter(Boolean);

function conPunto(valor: string) {
  const limpio = valor.trim();
  return limpio.endsWith('.') ? limpio : `${limpio}.`;
}

function sinPuntoFinal(valor: string) {
  return valor.trim().replace(/\.+$/, '');
}

function lineaAutor(autores: string[]) {
  const nombres = autores.map((autor) => autor.trim()).filter(Boolean);
  if (!nombres.length) return null;
  return `${nombres.length === 1 ? 'Autor' : 'Autores'}: ${conPunto(nombres.join(', '))}`;
}

function encabezado(tipo: string, datos: DatosSemanticosEdicion) {
  return [
    `Tipo de información: ${tipo}.`,
    `Título: ${conPunto(datos.titulo)}`,
    lineaAutor(datos.autores)
  ].filter((linea): linea is string => linea !== null);
}

function crearFragmento(tipo: TipoFragmento, indice: number, idioma: string, lineas: string[]): FragmentoPreparado {
  const texto = lineas.join('\n');
  return {
    tipo,
    indice,
    idioma,
    texto,
    huella: createHash('sha256').update(`${tipo}\0${indice}\0${idioma}\0${texto}`).digest('hex')
  };
}

function deduplicarTemas(datos: DatosSemanticosEdicion) {
  const vistos = new Set<string>();
  return [...datos.tags, ...datos.generos].map((tema) => tema.trim()).filter((tema) => {
    const clave = tema.toLowerCase();
    if (!tema || vistos.has(clave)) return false;
    vistos.add(clave);
    return true;
  });
}

function unidadesDeSinopsis(sinopsis: string): UnidadSinopsis[] {
  const segmentador = new Intl.Segmenter('es', { granularity: 'sentence' });
  return sinopsis.trim().split(/\n\s*\n/).flatMap((parrafo, indiceParrafo) => {
    const oraciones = [...segmentador.segment(parrafo)]
      .map(({ segment }) => segment.trim())
      .filter(Boolean);
    return oraciones.flatMap((oracion, indiceOracion) => {
      const palabrasOracion = palabras(oracion);
      const separador = indiceOracion === 0 && indiceParrafo > 0 ? '\n\n' : ' ';
      if (palabrasOracion.length <= MAX_PALABRAS_SINOPSIS) {
        return [{ texto: oracion, palabras: palabrasOracion.length, separador }];
      }
      return Array.from({ length: Math.ceil(palabrasOracion.length / MAX_PALABRAS_SINOPSIS) }, (_, indice) => {
        const porcion = palabrasOracion.slice(indice * MAX_PALABRAS_SINOPSIS, (indice + 1) * MAX_PALABRAS_SINOPSIS);
        return { texto: porcion.join(' '), palabras: porcion.length, separador: indice === 0 ? separador : ' ' };
      });
    });
  });
}

function textoUnidades(unidades: UnidadSinopsis[]) {
  return unidades.map((unidad, indice) => `${indice ? unidad.separador : ''}${unidad.texto}`).join('');
}

function solapamiento(unidades: UnidadSinopsis[]) {
  const resultado: UnidadSinopsis[] = [];
  let total = 0;
  for (const unidad of [...unidades].reverse()) {
    if (total + unidad.palabras > SOLAPAMIENTO_PALABRAS) break;
    resultado.unshift({ ...unidad, separador: resultado.length ? unidad.separador : ' ' });
    total += unidad.palabras;
  }
  return resultado;
}

function partirSinopsis(sinopsis: string) {
  const unidades = unidadesDeSinopsis(sinopsis);
  const trozos: UnidadSinopsis[][] = [];
  let actual: UnidadSinopsis[] = [];
  let total = 0;

  for (const unidad of unidades) {
    if (actual.length && total + unidad.palabras > MAX_PALABRAS_SINOPSIS) {
      trozos.push(actual);
      actual = solapamiento(actual);
      total = actual.reduce((suma, parte) => suma + parte.palabras, 0);
      if (total + unidad.palabras > MAX_PALABRAS_SINOPSIS) {
        actual = [];
        total = 0;
      }
    }
    actual.push(unidad);
    total += unidad.palabras;
  }
  if (actual.length) trozos.push(actual);
  return trozos.map(textoUnidades);
}

/** Construye textos deterministas, sin leer recursos externos. */
export function construirFragmentos(datos: DatosSemanticosEdicion): FragmentoPreparado[] {
  const fragmentos: FragmentoPreparado[] = [];
  const agregar = (tipo: TipoFragmento, lineas: string[]) =>
    fragmentos.push(crearFragmento(tipo, fragmentos.filter((fragmento) => fragmento.tipo === tipo).length, datos.idioma, lineas));

  const identidad = encabezado('identidad bibliográfica', datos);
  if (datos.serie?.trim()) {
    const serie = sinPuntoFinal(datos.serie);
    identidad.push(`Serie: ${conPunto(`${serie}${datos.serieNumero?.trim() ? `, volumen ${datos.serieNumero}` : ''}`)}`);
  }
  identidad.push(`Idioma: ${conPunto(datos.idioma)}`);
  agregar('identidad', identidad);

  const temas = deduplicarTemas(datos);
  if (temas.length) agregar('temas', [...encabezado('temas del libro', datos), `Temas: ${conPunto(temas.join(', '))}`]);

  if (datos.editorial?.trim() || datos.anio !== null || datos.paginas !== null || datos.isbn13?.trim()) {
    const editorial = encabezado('datos editoriales', datos);
    if (datos.editorial?.trim()) editorial.push(`Editorial: ${conPunto(datos.editorial)}`);
    if (datos.anio !== null) editorial.push(`Año de publicación: ${datos.anio}.`);
    if (datos.paginas !== null) editorial.push(`Páginas: ${datos.paginas}.`);
    if (datos.isbn13?.trim()) editorial.push(`ISBN-13: ${conPunto(datos.isbn13)}`);
    agregar('editorial', editorial);
  }

  if (datos.sinopsis?.trim()) {
    partirSinopsis(datos.sinopsis).forEach((cuerpo) => agregar('sinopsis', [...encabezado('sinopsis del libro', datos), `Sinopsis: ${conPunto(cuerpo)}`]));
  }
  return fragmentos;
}
