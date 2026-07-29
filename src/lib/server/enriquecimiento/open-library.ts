import { normalizarIsbn } from '../catalogo/normalizar';
import { esUrlPortadaExternaPermitida } from './portadas';
import type { FetchExterno, ResultadoEnriquecimiento } from './tipos';

type EdicionOpenLibrary = {
  title?: unknown;
  authors?: unknown;
  publishers?: unknown;
  publish_date?: unknown;
  number_of_pages?: unknown;
  languages?: unknown;
  excerpts?: unknown;
  cover?: unknown;
};

function texto(valor: unknown): string | null {
  return typeof valor === 'string' && valor.trim() ? valor.trim() : null;
}

function nombres(valor: unknown): string[] {
  if (!Array.isArray(valor)) return [];
  return valor
    .map((entrada) => entrada && typeof entrada === 'object' ? texto((entrada as { name?: unknown }).name) : null)
    .filter((nombre): nombre is string => nombre !== null);
}

function primerTexto(valor: unknown): string | null {
  return nombres(valor)[0] ?? null;
}

function idioma(valor: unknown): string {
  if (!Array.isArray(valor)) return 'spa';
  const clave = valor.find((entrada) => entrada && typeof entrada === 'object'
    ? texto((entrada as { key?: unknown }).key)
    : null) as { key?: unknown } | undefined;
  const codigo = clave && typeof clave.key === 'string' ? clave.key.split('/').at(-1) : null;
  return codigo && /^[a-z]{3}$/.test(codigo) ? codigo : 'spa';
}

function anio(valor: unknown): number | null {
  const coincidencia = texto(valor)?.match(/\b(\d{4})\b/);
  return coincidencia ? Number(coincidencia[1]) : null;
}

function paginas(valor: unknown): number | null {
  return typeof valor === 'number' && Number.isInteger(valor) && valor > 0 ? valor : null;
}

function sinopsis(valor: unknown): string | null {
  if (!Array.isArray(valor)) return null;
  for (const entrada of valor) {
    if (entrada && typeof entrada === 'object') {
      const textoEntrada = texto((entrada as { text?: unknown }).text);
      if (textoEntrada) return textoEntrada;
    }
  }
  return null;
}

function portada(valor: unknown): string | null {
  if (!valor || typeof valor !== 'object') return null;
  const candidata = texto((valor as { large?: unknown }).large);
  return candidata && esUrlPortadaExternaPermitida(candidata) ? candidata : null;
}

/**
 * Consulta una edición por ISBN en Open Library y no filtra su JSON fuera de
 * este módulo. La URL de portada queda separada porque no pertenece a
 * `LibroEntrante` ni a los archivos de Calibre.
 */
export async function buscarOpenLibraryPorIsbn(
  bruto: string,
  fetchExterno: FetchExterno = fetch
): Promise<ResultadoEnriquecimiento | null> {
  const isbn = normalizarIsbn(bruto);
  if (!isbn) return null;

  const consulta = new URL('https://openlibrary.org/api/books');
  consulta.search = new URLSearchParams({
    bibkeys: `ISBN:${isbn}`,
    format: 'json',
    jscmd: 'data'
  }).toString();

  const respuesta = await fetchExterno(consulta, {
    headers: { 'User-Agent': 'Lecturas/1.0 (biblioteca-familiar)' },
    signal: AbortSignal.timeout(10_000)
  });
  if (!respuesta.ok) return null;

  const cuerpo = await respuesta.json() as Record<string, EdicionOpenLibrary>;
  const edicion = cuerpo[`ISBN:${isbn}`];
  const titulo = texto(edicion?.title);
  if (!titulo) return null;

  return {
    libro: {
      titulo,
      autores: nombres(edicion.authors),
      idioma: idioma(edicion.languages),
      isbn,
      editorial: primerTexto(edicion.publishers),
      anio: anio(edicion.publish_date),
      paginas: paginas(edicion.number_of_pages),
      sinopsis: sinopsis(edicion.excerpts),
      fuente: 'open-library'
    },
    portadaUrl: portada(edicion.cover)
  };
}
