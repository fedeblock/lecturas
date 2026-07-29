import { normalizarIsbn } from '../catalogo/normalizar';
import { esUrlPortadaExternaPermitida } from './portadas';
import type { FetchExterno, ResultadoEnriquecimiento } from './tipos';

type EntidadInventaire = {
  type?: unknown;
  labels?: unknown;
  claims?: unknown;
  image?: unknown;
};

type RespuestaInventaire = {
  entities?: unknown;
  redirects?: unknown;
};

const IDIOMAS_WIKIDATA: Record<string, string> = {
  'wd:Q1321': 'spa',
  'wd:Q1860': 'eng',
  'wd:Q150': 'fra',
  'wd:Q5146': 'por',
  'wd:Q652': 'ita',
  'wd:Q188': 'deu'
};

function texto(valor: unknown): string | null {
  return typeof valor === 'string' && valor.trim() ? valor.trim() : null;
}

function primerClaim(entidad: EntidadInventaire, propiedad: string): string | null {
  const claims = entidad.claims;
  if (!claims || typeof claims !== 'object') return null;
  const valores = (claims as Record<string, unknown>)[propiedad];
  if (!Array.isArray(valores)) return null;
  const valor = valores[0];
  return texto(valor) ?? (typeof valor === 'number' && Number.isFinite(valor) ? String(valor) : null);
}

function titulo(entidad: EntidadInventaire): string | null {
  return primerClaim(entidad, 'wdt:P1476')
    ?? (entidad.labels && typeof entidad.labels === 'object'
      ? texto((entidad.labels as Record<string, unknown>).fromclaims)
      : null);
}

function idioma(entidad: EntidadInventaire): string {
  return IDIOMAS_WIKIDATA[primerClaim(entidad, 'wdt:P407') ?? ''] ?? 'spa';
}

function anio(entidad: EntidadInventaire): number | null {
  const coincidencia = primerClaim(entidad, 'wdt:P577')?.match(/\b(\d{4})\b/);
  return coincidencia ? Number(coincidencia[1]) : null;
}

function paginas(entidad: EntidadInventaire): number | null {
  const valor = primerClaim(entidad, 'wdt:P1104');
  const numero = valor ? Number(valor) : Number.NaN;
  return Number.isInteger(numero) && numero > 0 ? numero : null;
}

function portada(entidad: EntidadInventaire): string | null {
  const ruta = entidad.image && typeof entidad.image === 'object'
    ? texto((entidad.image as { url?: unknown }).url)
    : null;
  if (!ruta) return null;
  try {
    const url = new URL(ruta, 'https://inventaire.io');
    return esUrlPortadaExternaPermitida(url.toString()) ? url.toString() : null;
  } catch {
    return null;
  }
}

function edicionDe(cuerpo: RespuestaInventaire, isbn: string): EntidadInventaire | null {
  if (!cuerpo.entities || typeof cuerpo.entities !== 'object') return null;
  const entidades = cuerpo.entities as Record<string, EntidadInventaire>;
  const redireccion = cuerpo.redirects && typeof cuerpo.redirects === 'object'
    ? texto((cuerpo.redirects as Record<string, unknown>)[`isbn:${isbn}`])
    : null;
  const candidata = redireccion ? entidades[redireccion] : Object.values(entidades)
    .find((entidad) => entidad?.type === 'edition');
  return candidata?.type === 'edition' ? candidata : null;
}

/**
 * Consulta la base pública y libre de Inventaire. Sus relaciones no siempre
 * incluyen los nombres de autor o editorial, así que sólo normalizamos datos
 * que la propia edición devuelve directamente.
 */
export async function buscarInventairePorIsbn(
  bruto: string,
  fetchExterno: FetchExterno = fetch
): Promise<ResultadoEnriquecimiento | null> {
  const isbn = normalizarIsbn(bruto);
  if (!isbn) return null;

  const consulta = new URL('https://inventaire.io/api/entities/by-uris');
  consulta.search = new URLSearchParams({ uris: `isbn:${isbn}` }).toString();
  const respuesta = await fetchExterno(consulta, {
    headers: { 'User-Agent': 'Lecturas/1.0 (biblioteca-familiar)' },
    signal: AbortSignal.timeout(10_000)
  });
  if (!respuesta.ok) return null;

  const edicion = edicionDe(await respuesta.json() as RespuestaInventaire, isbn);
  const tituloEdicion = edicion ? titulo(edicion) : null;
  if (!edicion || !tituloEdicion) return null;

  return {
    libro: {
      titulo: tituloEdicion,
      autores: [],
      idioma: idioma(edicion),
      isbn,
      editorial: null,
      anio: anio(edicion),
      paginas: paginas(edicion),
      sinopsis: null,
      fuente: 'inventaire'
    },
    portadaUrl: portada(edicion)
  };
}
