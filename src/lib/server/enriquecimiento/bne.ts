import { normalizarIsbn } from '../catalogo/normalizar';
import type { FetchExterno, ResultadoFuenteBibliografica } from './tipos';

function valores(xml: string, nombre: string): string[] {
  const expresion = new RegExp(`<(?:[\\w-]+:)?${nombre}[^>]*>([\\s\\S]*?)<\\/(?:[\\w-]+:)?${nombre}>`, 'gi');
  return [...xml.matchAll(expresion)]
    .map((coincidencia) => coincidencia[1].replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').trim())
    .filter(Boolean);
}

function anio(valor: string | undefined): number | undefined {
  const coincidencia = valor?.match(/\b(\d{4})\b/);
  return coincidencia ? Number(coincidencia[1]) : undefined;
}

/** Consulta el SRU de la BNE por ISBN y recibe Dublin Core, el formato más estable para este uso. */
export async function buscarBnePorIsbn(
  bruto: string,
  fetchExterno: FetchExterno = fetch
): Promise<ResultadoFuenteBibliografica | null> {
  const isbn = normalizarIsbn(bruto);
  if (!isbn) return null;

  const consulta = new URL('https://catalogo.bne.es/view/sru/34BNE_INST');
  consulta.search = new URLSearchParams({
    operation: 'searchRetrieve', version: '1.2', query: `alma.isbn="${isbn}"`,
    recordSchema: 'dc', maximumRecords: '1'
  }).toString();
  const respuesta = await fetchExterno(consulta, {
    headers: { 'User-Agent': 'Lecturas/1.0 (biblioteca-familiar)' }, signal: AbortSignal.timeout(10_000)
  });
  if (!respuesta.ok) return null;

  const xml = await respuesta.text();
  const titulo = valores(xml, 'title')[0];
  if (!titulo) return null;
  const propuesta = {
    titulo,
    autores: valores(xml, 'creator'),
    editorial: valores(xml, 'publisher')[0],
    anio: anio(valores(xml, 'date')[0]),
    idioma: valores(xml, 'language')[0],
    tags: valores(xml, 'subject')
  };
  return { proveedor: 'bne', claveExterna: null, propuesta, portadaUrl: null };
}
