import { normalizarIsbn } from '../catalogo/normalizar';
import type { FetchExterno, ResultadoFuenteBibliografica } from './tipos';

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
