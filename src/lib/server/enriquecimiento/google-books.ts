import { normalizarIsbn } from '../catalogo/normalizar';
import { esUrlPortadaExternaPermitida } from './portadas';
import type { FetchExterno, ResultadoEnriquecimiento, ResultadoFuenteBibliografica } from './tipos';

type Volumen = { id?: unknown; volumeInfo?: Record<string, unknown> };

function texto(valor: unknown): string | undefined {
  return typeof valor === 'string' && valor.trim() ? valor.trim() : undefined;
}

function textos(valor: unknown): string[] {
  return Array.isArray(valor) ? valor.map(texto).filter((v): v is string => Boolean(v)) : [];
}

function idioma(valor: unknown): string | undefined {
  const codigo = texto(valor)?.toLowerCase();
  return codigo === 'es' ? 'spa' : codigo === 'en' ? 'eng' : codigo === 'fr' ? 'fra' : codigo;
}

function anio(valor: unknown): number | undefined {
  const coincidencia = texto(valor)?.match(/^\d{4}/);
  return coincidencia ? Number(coincidencia[0]) : undefined;
}

function enteroPositivo(valor: unknown): number | undefined {
  return typeof valor === 'number' && Number.isInteger(valor) && valor > 0 ? valor : undefined;
}

function portada(valor: unknown): string | null {
  const candidata = valor && typeof valor === 'object' ? texto((valor as Record<string, unknown>).thumbnail) : undefined;
  if (!candidata) return null;
  try {
    const url = new URL(candidata);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    url.protocol = 'https:';
    return url.toString();
  } catch { return null; }
}

export async function buscarGoogleBooksPorIsbn(
  bruto: string,
  fetchExterno: FetchExterno = fetch,
  apiKey = process.env.GOOGLE_BOOKS_API_KEY
): Promise<ResultadoFuenteBibliografica | null> {
  const isbn = normalizarIsbn(bruto);
  if (!isbn) return null;
  const consulta = new URL('https://www.googleapis.com/books/v1/volumes');
  consulta.search = new URLSearchParams({ q: `isbn:${isbn}`, maxResults: '1', ...(apiKey ? { key: apiKey } : {}) }).toString();
  const respuesta = await fetchExterno(consulta, { signal: AbortSignal.timeout(10_000) });
  if (!respuesta.ok) return null;
  const cuerpo = await respuesta.json() as { items?: Volumen[] };
  const volumen = cuerpo.items?.[0];
  const datos = volumen?.volumeInfo;
  const titulo = texto(datos?.title);
  if (!titulo) return null;
  return {
    proveedor: 'google-books', claveExterna: texto(volumen?.id) ?? null,
    propuesta: {
      titulo, autores: textos(datos?.authors), editorial: texto(datos?.publisher),
      anio: anio(datos?.publishedDate), idioma: idioma(datos?.language), paginas: enteroPositivo(datos?.pageCount),
      sinopsis: texto(datos?.description), tags: textos(datos?.categories)
    },
    portadaUrl: portada(datos?.imageLinks)
  };
}

/**
 * Los códigos de Google traducidos a los tres del catálogo.
 *
 * Se aceptan también los de tres letras por si Google los devuelve ya así. Los
 * idiomas son los que hay en la biblioteca; cualquier otro cae a `spa`, que es
 * lo mismo que hacen Open Library e Inventaire.
 */
const IDIOMAS_ESCANEO: Record<string, string> = {
  es: 'spa', en: 'eng', fr: 'fra', pt: 'por', it: 'ita', de: 'deu',
  spa: 'spa', eng: 'eng', fra: 'fra', por: 'por', ita: 'ita', deu: 'deu'
};

/**
 * El mismo volumen de Google, pero convertido a lo que el escaneo da de alta.
 *
 * Reutiliza el lector de arriba: la diferencia no está en la petición sino en
 * el contrato de salida. `ResultadoFuenteBibliografica` es una PROPUESTA que
 * revisa una persona y admite huecos; `ResultadoEnriquecimiento` es una ficha
 * que entra al catálogo y no los admite.
 *
 * El idioma se traduce a tres letras SIEMPRE: `resultadoDeConfirmacion`
 * rechaza el resultado entero si no lo son, y ese rechazo ocurre después de
 * que la pantalla de confirmación ya se haya visto.
 */
export async function buscarGoogleBooksEscaneoPorIsbn(
  bruto: string,
  fetchExterno: FetchExterno = fetch,
  apiKey = process.env.GOOGLE_BOOKS_API_KEY
): Promise<ResultadoEnriquecimiento | null> {
  const isbn = normalizarIsbn(bruto);
  if (!isbn) return null;

  const fuente: ResultadoFuenteBibliografica | null =
    await buscarGoogleBooksPorIsbn(isbn, fetchExterno, apiKey);
  const titulo = fuente?.propuesta.titulo;
  if (!fuente || !titulo) return null;

  const { propuesta } = fuente;
  return {
    libro: {
      titulo,
      autores: propuesta.autores ?? [],
      idioma: IDIOMAS_ESCANEO[propuesta.idioma ?? ''] ?? 'spa',
      isbn,
      editorial: propuesta.editorial ?? null,
      anio: propuesta.anio ?? null,
      paginas: propuesta.paginas ?? null,
      // 2000 es el techo de `resultadoDeConfirmacion`, que devuelve `null` por
      // encima. Cortarla acá hace que el escaneo y la cola guarden lo mismo.
      sinopsis: propuesta.sinopsis?.slice(0, 2_000) ?? null,
      // Las categorías de Google NO viajan como tags por acá. El escaneo pasa
      // por `resultadoDeConfirmacion`, que reconstruye la ficha campo a campo y
      // no incluye ese, y `procesarUno` tampoco lo escribe: ponerlas sería un
      // dato que nadie persiste. Donde sí sobreviven es en la otra cadena, la
      // de propuestas de `fuentes.ts`, que no pasa por la confirmación.
      fuente: 'google-books'
    },
    // La lista de hosts es de ESTA cadena: que el lector la haya forzado a
    // https no dice nada sobre si el catálogo la va a poder descargar.
    portadaUrl: fuente.portadaUrl && esUrlPortadaExternaPermitida(fuente.portadaUrl)
      ? fuente.portadaUrl
      : null
  };
}
