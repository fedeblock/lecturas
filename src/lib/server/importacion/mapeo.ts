/*
 * i18n-resuelto: acá no hay interfaz.
 *
 * Las cadenas son nombres de COLUMNA que traen los CSV de Goodreads y
 * StoryGraph —«book title», «título», «number of pages»—: se comparan contra el
 * fichero que sube alguien, así que son datos de entrada y no texto de pantalla.
 * Por eso están en los dos idiomas ya, y por eso no se tocan.
 */
import type { LibroEntrante } from '../catalogo/resolver';
import type { FilaCsv } from './csv';

export const CAMPOS_DESTINO = [
  'titulo', 'autores', 'isbn', 'idioma', 'editorial', 'anio', 'paginas', 'ignorar'
] as const;
export type CampoDestino = (typeof CAMPOS_DESTINO)[number];
export type Mapeo = Record<string, CampoDestino>;

// Cabeceras conocidas, normalizadas a minúsculas. Cubre Goodreads,
// StoryGraph y las exportaciones habituales en español e inglés.
const CONOCIDAS: Record<string, CampoDestino> = {
  'title': 'titulo', 'titulo': 'titulo', 'título': 'titulo', 'book title': 'titulo',
  'author': 'autores', 'authors': 'autores', 'autor': 'autores', 'autores': 'autores',
  'isbn': 'isbn', 'isbn13': 'isbn', 'isbn-13': 'isbn',
  'language': 'idioma', 'idioma': 'idioma',
  'publisher': 'editorial', 'editorial': 'editorial',
  'year published': 'anio', 'original publication year': 'anio', 'year': 'anio',
  'anio': 'anio', 'año': 'anio',
  'number of pages': 'paginas', 'pages': 'paginas', 'paginas': 'paginas', 'páginas': 'paginas'
};

/** Propone un mapeo automático. Todo lo desconocido se ignora. */
export function proponerMapeo(cabeceras: string[]): Mapeo {
  const m: Mapeo = {};
  for (const c of cabeceras) {
    m[c] = CONOCIDAS[c.trim().toLowerCase()] ?? 'ignorar';
  }
  // Si hay ISBN e ISBN13, gana el de 13 y el otro se ignora.
  const isbn13 = cabeceras.find((c) => ['isbn13', 'isbn-13'].includes(c.trim().toLowerCase()));
  if (isbn13) {
    for (const c of cabeceras) {
      if (c !== isbn13 && c.trim().toLowerCase() === 'isbn') m[c] = 'ignorar';
    }
  }
  // Un export real de Goodreads trae "Year Published" (el año de esta
  // edición) Y "Original Publication Year" (el de la obra original): ambos
  // se reconocen como "anio", y sin este desempate validarMapeo rechazaría
  // el CSV real por "dos columnas para el mismo campo" antes de que el
  // usuario tocara nada. Mismo criterio que ISBN13 sobre ISBN: gana la
  // columna del año de esta edición.
  const yearPublished = cabeceras.find((c) => c.trim().toLowerCase() === 'year published');
  if (yearPublished) {
    for (const c of cabeceras) {
      if (c !== yearPublished && c.trim().toLowerCase() === 'original publication year') {
        m[c] = 'ignorar';
      }
    }
  }
  return m;
}

export function validarMapeo(m: Mapeo): { valido: boolean; errores: string[] } {
  const errores: string[] = [];
  const usados = Object.values(m).filter((v) => v !== 'ignorar');

  for (const obligatorio of ['titulo', 'autores'] as const) {
    if (!usados.includes(obligatorio)) {
      errores.push(`Falta asignar una columna al campo "${obligatorio}".`);
    }
  }
  for (const campo of new Set(usados)) {
    if (usados.filter((v) => v === campo).length > 1) {
      errores.push(`Hay más de una columna asignada a "${campo}".`);
    }
  }
  return { valido: errores.length === 0, errores };
}

/** Goodreads envuelve los ISBN como ="9780441172719" para que Excel no los rompa. */
function limpiarValor(bruto: string | undefined): string {
  if (!bruto) return '';
  const m = bruto.trim().match(/^="(.*)"$/);
  return (m ? m[1] : bruto).trim();
}

function columnaDe(m: Mapeo, campo: CampoDestino): string | undefined {
  return Object.keys(m).find((c) => m[c] === campo);
}

function entero(v: string): number | null {
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) ? n : null;
}

/** Convierte una fila del CSV en un LibroEntrante. Devuelve null si es inservible. */
export function aLibroEntrante(fila: FilaCsv, m: Mapeo): LibroEntrante | null {
  const valor = (campo: CampoDestino) => {
    const col = columnaDe(m, campo);
    return col ? limpiarValor(fila[col]) : '';
  };

  const titulo = valor('titulo');
  if (!titulo) return null;

  const autores = valor('autores').split(/[,;]/).map((s) => s.trim()).filter(Boolean);
  const isbn = valor('isbn');

  return {
    titulo,
    autores,
    idioma: valor('idioma') || 'spa',
    isbn: isbn || null,
    editorial: valor('editorial') || null,
    anio: entero(valor('anio')),
    paginas: entero(valor('paginas')),
    fuente: 'csv'
  };
}
