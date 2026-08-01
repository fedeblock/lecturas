import { normalizarIsbn } from '../catalogo/normalizar';
import type { FetchExterno, ResultadoFuenteBibliografica } from './tipos';

type Binding = Record<string, { value?: unknown }>;

function texto(fila: Binding, campo: string): string | undefined {
  const valor = fila[campo]?.value;
  return typeof valor === 'string' && valor.trim() ? valor.trim() : undefined;
}

function idioma(codigo: string | undefined): string | undefined {
  return codigo === 'es' ? 'spa' : codigo === 'en' ? 'eng' : codigo === 'fr' ? 'fra' : codigo;
}

/** Wikidata sólo es válida si el resultado devuelve el ISBN exacto consultado. */
export async function buscarWikidataPorIsbn(
  bruto: string,
  fetchExterno: FetchExterno = fetch
): Promise<ResultadoFuenteBibliografica | null> {
  const isbn = normalizarIsbn(bruto);
  if (!isbn) return null;
  const consulta = `
    SELECT ?item ?titulo ?autor ?idioma ?tema ?isbn WHERE {
      ?item wdt:P212 "${isbn}" .
      OPTIONAL { ?item wdt:P1476 ?titulo . }
      OPTIONAL { ?item wdt:P50 ?autorItem . ?autorItem rdfs:label ?autor FILTER(lang(?autor) = "es" || lang(?autor) = "en") }
      OPTIONAL { ?item wdt:P407 ?idiomaItem . ?idiomaItem wdt:P218 ?idioma }
      OPTIONAL { ?item wdt:P921 ?temaItem . ?temaItem rdfs:label ?tema FILTER(lang(?tema) = "es" || lang(?tema) = "en") }
      BIND("${isbn}" AS ?isbn)
    } LIMIT 20`;
  const url = new URL('https://query.wikidata.org/sparql');
  url.search = new URLSearchParams({ query: consulta, format: 'json' }).toString();
  const respuesta = await fetchExterno(url, {
    headers: { Accept: 'application/sparql-results+json', 'User-Agent': 'Lecturas/1.0 (biblioteca-familiar)' },
    signal: AbortSignal.timeout(10_000)
  });
  if (!respuesta.ok) return null;
  const cuerpo = await respuesta.json() as { results?: { bindings?: Binding[] } };
  const filas = cuerpo.results?.bindings ?? [];
  const primera = filas.find((fila) => normalizarIsbn(texto(fila, 'isbn')) === isbn);
  const titulo = primera && texto(primera, 'titulo');
  if (!primera || !titulo) return null;
  const clave = texto(primera, 'item')?.split('/').at(-1) ?? null;
  return {
    proveedor: 'wikidata', claveExterna: clave,
    propuesta: {
      titulo,
      autores: [...new Set(filas.map((fila) => texto(fila, 'autor')).filter((v): v is string => Boolean(v)))],
      idioma: idioma(texto(primera, 'idioma')),
      tags: [...new Set(filas.map((fila) => texto(fila, 'tema')).filter((v): v is string => Boolean(v)))]
    },
    portadaUrl: null
  };
}
