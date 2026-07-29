import type { FetchExterno } from '../enriquecimiento/tipos';

/**
 * Cotas al texto de un tercero antes de que entre a la base. Los géneros van a
 * una columna jsonb y la descripción a un text: ninguno de los dos tiene
 * límite propio, así que el límite lo pone esto.
 */
export const MAX_GENEROS = 10;
export const MAX_LARGO_GENERO = 60;
export const MAX_DESCRIPCION = 8000;

const TIEMPO_LIMITE_MS = 10_000;

/**
 * Los endpoints internos de Goodreads rechazan las peticiones sin un
 * User-Agent de navegador. No es evasión: es el mínimo para que respondan.
 */
const NAVEGADOR = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ' +
  'AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const URL_AUTOCOMPLETAR = 'https://www.goodreads.com/book/auto_complete';
const URL_LIBRO = 'https://www.goodreads.com/book/show';

const CONSULTA_GRAPHQL = `query libro($id: Int!) {
  getBookByLegacyId(legacyId: $id) {
    title
    description
    bookGenres { genre { name } }
    bookSeries { userPosition series { title } }
    details { publisher numPages isbn13 language { name } }
    work { legacyId stats { averageRating ratingsCount textReviewsCount } }
  }
}`;

export type IdentidadGoodreads = {
  legacyId: string;
  workId: string | null;
  tituloDesnudo: string;
  autor: string | null;
  valoracion: number | null;
  valoraciones: number;
  paginas: number | null;
};

export type DatosGoodreads = {
  legacyId: string;
  workId: string | null;
  titulo: string;
  descripcion: string | null;
  generos: string[];
  serieTitulo: string | null;
  seriePosicion: string | null;
  paginas: number | null;
  valoracion: number | null;
  valoraciones: number;
  resenas: number;
};

export type ClienteGoodreads = {
  autocompletar(termino: string): Promise<IdentidadGoodreads | null>;
  porLegacyId(legacyId: string): Promise<DatosGoodreads | null>;
};

function texto(valor: unknown): string | null {
  return typeof valor === 'string' && valor.trim() ? valor.trim() : null;
}

function entero(valor: unknown): number | null {
  const n = typeof valor === 'string' ? Number(valor) : valor;
  return typeof n === 'number' && Number.isInteger(n) && n >= 0 ? n : null;
}

/**
 * Cero valoraciones se traduce a null, no a 0.0: «Cuentos» de Wang Meng existe
 * en Goodreads con avgRating 0.0 y ninguna valoración, y mostrar «0 estrellas»
 * sería decir algo falso sobre el libro.
 */
function valoracionDe(cruda: unknown, valoraciones: number): number | null {
  if (valoraciones <= 0) return null;
  const n = typeof cruda === 'string' ? Number(cruda) : cruda;
  return typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : null;
}

function generosDe(valor: unknown): string[] {
  if (!Array.isArray(valor)) return [];
  return valor
    .map((entrada) => {
      const g = entrada && typeof entrada === 'object'
        ? (entrada as { genre?: { name?: unknown } }).genre
        : null;
      return texto(g?.name);
    })
    .filter((n): n is string => n !== null)
    .slice(0, MAX_GENEROS)
    .map((n) => n.slice(0, MAX_LARGO_GENERO));
}

function descripcionDe(valor: unknown): string | null {
  const t = texto(valor);
  return t ? t.slice(0, MAX_DESCRIPCION) : null;
}

export function crearClienteGoodreads(opciones: {
  fetchExterno?: FetchExterno;
  apiKey?: string;
  urlGraphql?: string;
} = {}): ClienteGoodreads {
  const pedir = opciones.fetchExterno ?? fetch;
  const apiKey = opciones.apiKey ?? process.env.GOODREADS_API_KEY;
  const urlGraphql = opciones.urlGraphql ?? process.env.GOODREADS_GRAPHQL_URL;

  /** Una respuesta JSON, o null. El 202 vacío de Cloudflare cae acá. */
  async function json(entrada: string | URL, init?: RequestInit): Promise<unknown> {
    try {
      const respuesta = await pedir(entrada, {
        ...init,
        signal: AbortSignal.timeout(TIEMPO_LIMITE_MS)
      });
      if (!respuesta.ok) return null;
      const cuerpo = await respuesta.text();
      if (!cuerpo.trim()) return null;
      return JSON.parse(cuerpo);
    } catch {
      return null;
    }
  }

  async function autocompletar(termino: string): Promise<IdentidadGoodreads | null> {
    if (!termino.trim()) return null;
    const url = new URL(URL_AUTOCOMPLETAR);
    url.search = new URLSearchParams({ format: 'json', q: termino }).toString();

    const cuerpo = await json(url, { headers: { 'User-Agent': NAVEGADOR } });
    if (!Array.isArray(cuerpo) || cuerpo.length === 0) return null;

    const primero = cuerpo[0] as Record<string, unknown>;
    const legacyId = texto(primero.bookId);
    const tituloDesnudo = texto(primero.bookTitleBare) ?? texto(primero.title);
    if (!legacyId || !tituloDesnudo) return null;

    const valoraciones = entero(primero.ratingsCount) ?? 0;
    const autor = primero.author && typeof primero.author === 'object'
      ? texto((primero.author as { name?: unknown }).name)
      : null;

    return {
      legacyId,
      workId: texto(primero.workId),
      tituloDesnudo,
      autor,
      valoracion: valoracionDe(primero.avgRating, valoraciones),
      valoraciones,
      paginas: entero(primero.numPages)
    };
  }

  async function porGraphql(legacyId: number): Promise<DatosGoodreads | null> {
    if (!apiKey || !urlGraphql) return null;

    const cuerpo = await json(urlGraphql, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Api-Key': apiKey,
        'User-Agent': NAVEGADOR
      },
      body: JSON.stringify({ query: CONSULTA_GRAPHQL, variables: { id: legacyId } })
    });

    const libro = (cuerpo as { data?: { getBookByLegacyId?: Record<string, unknown> } })
      ?.data?.getBookByLegacyId;
    const titulo = texto(libro?.title);
    if (!libro || !titulo) return null;

    const work = libro.work as { legacyId?: unknown; stats?: Record<string, unknown> } | undefined;
    const stats = work?.stats ?? {};
    const valoraciones = entero(stats.ratingsCount) ?? 0;
    const serie = Array.isArray(libro.bookSeries) ? libro.bookSeries[0] : null;
    const detalles = libro.details as { numPages?: unknown } | undefined;

    return {
      legacyId: String(legacyId),
      workId: work?.legacyId != null ? String(work.legacyId) : null,
      titulo,
      descripcion: descripcionDe(libro.description),
      generos: generosDe(libro.bookGenres),
      serieTitulo: serie && typeof serie === 'object'
        ? texto((serie as { series?: { title?: unknown } }).series?.title)
        : null,
      seriePosicion: serie && typeof serie === 'object'
        ? texto((serie as { userPosition?: unknown }).userPosition)
        : null,
      paginas: entero(detalles?.numPages),
      valoracion: valoracionDe(stats.averageRating, valoraciones),
      valoraciones,
      resenas: entero(stats.textReviewsCount) ?? 0
    };
  }

  /**
   * Respaldo sin clave: la propia página del libro trae el mismo grafo dentro
   * de `__NEXT_DATA__`. Existe porque la X-Api-Key de arriba es una clave fija
   * tomada de un cliente de terceros y va a rotar; esto sobrevive a eso.
   *
   * Cloudflare la corta a las pocas peticiones, así que solo sirve con una
   * caché por delante — nunca como vía principal.
   */
  async function porPagina(legacyId: number): Promise<DatosGoodreads | null> {
    let html: string;
    try {
      const respuesta = await pedir(`${URL_LIBRO}/${legacyId}`, {
        headers: { 'User-Agent': NAVEGADOR },
        signal: AbortSignal.timeout(TIEMPO_LIMITE_MS)
      });
      if (!respuesta.ok) return null;
      html = await respuesta.text();
    } catch {
      return null;
    }

    const marca = html.match(
      /<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/
    );
    if (!marca) return null;

    let apollo: Record<string, Record<string, unknown>>;
    try {
      const datos = JSON.parse(marca[1]) as {
        props?: { pageProps?: { apolloState?: Record<string, Record<string, unknown>> } };
      };
      apollo = datos.props?.pageProps?.apolloState ?? {};
    } catch {
      return null;
    }

    // La página trae también los libros relacionados: hay que quedarse con el
    // que corresponde al legacyId pedido, no con el primer `Book:`.
    const libro = Object.entries(apollo)
      .find(([clave, valor]) => clave.startsWith('Book:') && Number(valor.legacyId) === legacyId)
      ?.[1];
    const titulo = texto(libro?.title);
    if (!libro || !titulo) return null;

    /** apolloState está normalizado: las relaciones son `{ __ref: 'clave' }`. */
    function resolver(valor: unknown): Record<string, unknown> | null {
      if (!valor || typeof valor !== 'object') return null;
      const ref = (valor as { __ref?: unknown }).__ref;
      if (typeof ref === 'string') return apollo[ref] ?? null;
      return valor as Record<string, unknown>;
    }

    const work = resolver(libro.work)
      ?? Object.entries(apollo).find(([c]) => c.startsWith('Work:'))?.[1]
      ?? null;
    const stats = (work?.stats ?? {}) as Record<string, unknown>;
    const valoraciones = entero(stats.ratingsCount) ?? 0;

    const serie = Array.isArray(libro.bookSeries) ? libro.bookSeries[0] : null;
    const datosSerie = serie && typeof serie === 'object'
      ? resolver((serie as { series?: unknown }).series)
      : null;
    const detalles = libro.details as { numPages?: unknown } | undefined;

    return {
      legacyId: String(legacyId),
      workId: work?.legacyId != null ? String(work.legacyId) : null,
      titulo,
      // La variante ya sin etiquetas solo existe acá, y es mejor que limpiar el
      // HTML a mano.
      descripcion: descripcionDe(libro['description({"stripped":true})'] ?? libro.description),
      generos: generosDe(libro.bookGenres),
      serieTitulo: texto(datosSerie?.title),
      seriePosicion: serie && typeof serie === 'object'
        ? texto((serie as { userPosition?: unknown }).userPosition)
        : null,
      paginas: entero(detalles?.numPages),
      valoracion: valoracionDe(stats.averageRating, valoraciones),
      valoraciones,
      resenas: entero(stats.textReviewsCount) ?? 0
    };
  }

  async function porLegacyId(legacyId: string): Promise<DatosGoodreads | null> {
    // El id va a una URL y a una variable GraphQL de tipo Int: si no es un
    // entero, no se sale a la red.
    if (!/^\d+$/.test(legacyId)) return null;
    const id = Number(legacyId);
    if (!Number.isSafeInteger(id)) return null;

    return (await porGraphql(id)) ?? (await porPagina(id));
  }

  return { autocompletar, porLegacyId };
}
