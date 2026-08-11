/*
 * i18n-resuelto: los mensajes de este módulo están en INGLÉS a propósito.
 *
 * Ninguna ruta lo importa: sus errores solo llegan al registro del servidor, y
 * el registro de este proyecto se lee en inglés. Ver «Qué error se traduce» en
 * el spec de i18n.
 */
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
/** La página pública de un libro. Se usa como respaldo del cliente y, con el
 *  `legacyId` guardado, para enlazar la ficha. */
export const URL_LIBRO = 'https://www.goodreads.com/book/show';

const CONSULTA_GRAPHQL = `query libro($id: Int!) {
  getBookByLegacyId(legacyId: $id) {
    title
    description
    imageUrl
    primaryContributorEdge { node { name } }
    bookGenres { genre { name } }
    bookSeries { userPosition series { title } }
    details { publisher numPages isbn13 language { name } }
    work { legacyId stats { averageRating ratingsCount textReviewsCount ratingsCountDist } }
  }
}`;

/**
 * Los tres desenlaces posibles de una consulta, separados a propósito.
 *
 * `vacio` es «Goodreads contestó y no tiene esto»; `fallo` es «Goodreads no
 * contestó». Fundirlos en un `null` —como hacía la primera versión— hacía que
 * un corte de Cloudflare quedara registrado como «este libro no existe», con
 * siete días de frescura y sin reintento: bastaba un rate-limit de cinco
 * minutos para dejar decenas de fichas sin bloque durante una semana.
 */
export type RespuestaGoodreads<T> =
  | { estado: 'ok'; datos: T }
  | { estado: 'vacio' }
  | { estado: 'fallo'; motivo: string };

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
  /** El ISBN-13 de la edición que Goodreads considera principal, si lo publica. */
  isbn13: string | null;
  /** El autor principal. Goodreads solo expone uno por esta vía. */
  autor: string | null;
  /**
   * El idioma tal como lo publica Goodreads: un NOMBRE en inglés («Spanish;
   * Castilian»), no un código. La traducción a ISO 639-2 la hace quien lo use;
   * acá se expone crudo porque el cliente no conoce el catálogo.
   */
  idiomaNombre: string | null;
  /**
   * La portada tal como la publica Goodreads, sin descargar.
   *
   * Todavía no está comprobada contra `HOSTS_PORTADA`: acá solo se sabe que es
   * una dirección http(s). Quien la vaya a usar la valida.
   */
  portadaUrl: string | null;
  descripcion: string | null;
  generos: string[];
  serieTitulo: string | null;
  seriePosicion: string | null;
  paginas: number | null;
  valoracion: number | null;
  valoraciones: number;
  resenas: number;
  /**
   * Cuántas valoraciones tiene de cada estrella, de 1 a 5.
   *
   * El orden está COMPROBADO contra la API, no supuesto: para «2001», la media
   * ponderada de [4408,10915,53608,124199,149392] tomando el índice 0 como una
   * estrella da 4,18, que es exactamente su `averageRating`; al revés daría
   * 2,82. Y la suma coincide al entero con `ratingsCount` en los tres libros
   * que se probaron.
   */
  distribucion: number[] | null;
};

export type ClienteGoodreads = {
  autocompletar(termino: string): Promise<RespuestaGoodreads<IdentidadGoodreads>>;
  porLegacyId(legacyId: string): Promise<RespuestaGoodreads<DatosGoodreads>>;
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
  const nombres = valor
    .map((entrada) => {
      const g = entrada && typeof entrada === 'object'
        ? (entrada as { genre?: { name?: unknown } }).genre
        : null;
      return texto(g?.name);
    })
    .filter((n): n is string => n !== null)
    .map((n) => n.slice(0, MAX_LARGO_GENERO));

  // Se deduplica DESPUÉS de truncar: dos géneros distintos pueden colapsar al
  // mismo texto al cortarlos a 60 caracteres, y la plantilla usa el nombre
  // como clave del {#each} — una clave repetida es un error en tiempo de
  // ejecución al hidratar.
  return [...new Set(nombres)].slice(0, MAX_GENEROS);
}

/**
 * La descripción tal como llega, acotada en TAMAÑO.
 *
 * Acá solo se pone el techo, que es lo que le toca al límite con la red. Quitar
 * las etiquetas se hace al escribir la fila, en `recepcion.ts`: la variante
 * `stripped:true` no siempre existe, así que la descripción con HTML puede
 * entrar por acá o por cualquier otro constructor de `DatosGoodreads`, y el
 * único sitio que puede prometer que la COLUMNA está limpia es el que la
 * escribe.
 */
/**
 * El desglose por estrella, o null si no vino entero.
 *
 * Se exige EXACTAMENTE cinco enteros no negativos, y con al menos una
 * valoración: un array corto, con huecos o todo a cero no es un desglose, es
 * ruido, y dibujarlo daría cinco barras vacías con aire de dato. Ante la duda,
 * no hay bloque — que es la misma regla que ya sigue `valoracionDe`.
 */
function distribucionDe(valor: unknown): number[] | null {
  if (!Array.isArray(valor) || valor.length !== 5) return null;
  const nums = valor.map((n) => entero(n));
  if (nums.some((n) => n === null || n < 0)) return null;
  const d = nums as number[];
  return d.some((n) => n > 0) ? d : null;
}

function descripcionDe(valor: unknown): string | null {
  const t = texto(valor);
  return t ? t.slice(0, MAX_DESCRIPCION) : null;
}

/**
 * La portada, normalizada a https, o null.
 *
 * Se acepta http y se fuerza a https —igual que hace el lector de Google
 * Books— porque el host que responde es el mismo y lo sirve por las dos.
 * Cualquier otro esquema (`javascript:`, `data:`) se descarta acá.
 */
function portadaDe(valor: unknown): string | null {
  const candidata = texto(valor);
  if (!candidata) return null;
  try {
    const url = new URL(candidata);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    url.protocol = 'https:';
    return url.toString();
  } catch {
    return null;
  }
}

/**
 * Convierte un libro ya localizado a `DatosGoodreads`.
 *
 * `resolver` es lo único que distingue a las dos fuentes: en GraphQL los
 * objetos vienen incrustados y se devuelven tal cual; en `__NEXT_DATA__` el
 * grafo está normalizado y hay que seguir los `{ __ref }`. Antes eran dos
 * copias del mismo mapeo de 17 campos, y la del respaldo es justamente la que
 * pasa a ser el camino principal el día que la clave rote: una corrección
 * aplicada a una sola de las dos habría producido datos distintos según qué
 * camino respondiera.
 */
function mapearLibro(
  libro: Record<string, unknown>,
  legacyId: number,
  resolver: (valor: unknown) => Record<string, unknown> | null
): RespuestaGoodreads<DatosGoodreads> {
  const titulo = texto(libro.title);
  if (!titulo) return { estado: 'vacio' };

  const work = resolver(libro.work);
  const stats = (work?.stats ?? {}) as Record<string, unknown>;
  const valoraciones = entero(stats.ratingsCount) ?? 0;

  const serie = Array.isArray(libro.bookSeries) ? libro.bookSeries[0] : null;
  const datosSerie = serie && typeof serie === 'object'
    ? resolver((serie as { series?: unknown }).series)
    : null;
  const detalles = libro.details as {
    numPages?: unknown; isbn13?: unknown; language?: unknown;
  } | undefined;

  // En GraphQL el `node` viene incrustado; en `apolloState` viene como
  // `{ __ref }`. Pasa por el mismo `resolver` que la serie y el work: es
  // justamente para lo que está el parámetro.
  const contribuidor = resolver(
    libro.primaryContributorEdge && typeof libro.primaryContributorEdge === 'object'
      ? (libro.primaryContributorEdge as { node?: unknown }).node
      : null
  );

  return {
    estado: 'ok',
    datos: {
      legacyId: String(legacyId),
      workId: work?.legacyId != null ? String(work.legacyId) : null,
      titulo,
      isbn13: texto(detalles?.isbn13),
      autor: texto(contribuidor?.name),
      // En `apolloState` el objeto viene incrustado, no por referencia: no pasa
      // por `resolver` como el autor.
      idiomaNombre: detalles?.language && typeof detalles.language === 'object'
        ? texto((detalles.language as { name?: unknown }).name)
        : null,
      portadaUrl: portadaDe(libro.imageUrl),
      // La variante ya sin etiquetas solo existe en `__NEXT_DATA__`; donde no
      // está, `??` cae en la descripción con HTML, que la plantilla escapa.
      descripcion: descripcionDe(libro['description({"stripped":true})'] ?? libro.description),
      generos: generosDe(libro.bookGenres),
      serieTitulo: texto(datosSerie?.title),
      seriePosicion: serie && typeof serie === 'object'
        ? texto((serie as { userPosition?: unknown }).userPosition)
        : null,
      paginas: entero(detalles?.numPages),
      valoracion: valoracionDe(stats.averageRating, valoraciones),
      valoraciones,
      resenas: entero(stats.textReviewsCount) ?? 0,
      distribucion: distribucionDe(stats.ratingsCountDist)
    }
  };
}

export function crearClienteGoodreads(opciones: {
  fetchExterno?: FetchExterno;
  apiKey?: string;
  urlGraphql?: string;
} = {}): ClienteGoodreads {
  const pedir = opciones.fetchExterno ?? fetch;
  const apiKey = opciones.apiKey ?? process.env.GOODREADS_API_KEY;
  const urlGraphql = opciones.urlGraphql ?? process.env.GOODREADS_GRAPHQL_URL;

  /**
   * Una respuesta JSON, o el motivo por el que no hubo. El 202 con cuerpo
   * vacío con que Cloudflare corta es un `fallo`, no un «no existe».
   */
  async function json(
    entrada: string | URL,
    init?: RequestInit
  ): Promise<RespuestaGoodreads<unknown>> {
    let respuesta: Response;
    try {
      respuesta = await pedir(entrada, {
        ...init,
        signal: AbortSignal.timeout(TIEMPO_LIMITE_MS)
      });
    } catch (error) {
      return { estado: 'fallo', motivo: error instanceof Error ? error.message : 'Network unavailable.' };
    }

    if (!respuesta.ok) return { estado: 'fallo', motivo: `HTTP ${respuesta.status}.` };

    let cuerpo: string;
    try {
      cuerpo = await respuesta.text();
    } catch {
      return { estado: 'fallo', motivo: 'Could not read the response.' };
    }
    // Cuerpo vacío con un 2xx: es la forma en que Cloudflare corta, y hay que
    // reintentarlo, no darlo por inexistente.
    if (!cuerpo.trim()) return { estado: 'fallo', motivo: 'Empty response (Cloudflare).' };

    try {
      return { estado: 'ok', datos: JSON.parse(cuerpo) };
    } catch {
      return { estado: 'fallo', motivo: 'Response is not JSON.' };
    }
  }

  async function autocompletar(termino: string): Promise<RespuestaGoodreads<IdentidadGoodreads>> {
    if (!termino.trim()) return { estado: 'vacio' };
    const url = new URL(URL_AUTOCOMPLETAR);
    url.search = new URLSearchParams({ format: 'json', q: termino }).toString();

    const respuesta = await json(url, { headers: { 'User-Agent': NAVEGADOR } });
    if (respuesta.estado !== 'ok') return respuesta;
    if (!Array.isArray(respuesta.datos) || respuesta.datos.length === 0) return { estado: 'vacio' };

    const primero = respuesta.datos[0] as Record<string, unknown>;
    const legacyId = texto(primero.bookId);
    const tituloDesnudo = texto(primero.bookTitleBare) ?? texto(primero.title);
    if (!legacyId || !tituloDesnudo) return { estado: 'vacio' };

    const valoraciones = entero(primero.ratingsCount) ?? 0;
    const autor = primero.author && typeof primero.author === 'object'
      ? texto((primero.author as { name?: unknown }).name)
      : null;

    return {
      estado: 'ok',
      datos: {
        legacyId,
        workId: texto(primero.workId),
        tituloDesnudo,
        autor,
        valoracion: valoracionDe(primero.avgRating, valoraciones),
        valoraciones,
        paginas: entero(primero.numPages)
      }
    };
  }

  async function porGraphql(legacyId: number): Promise<RespuestaGoodreads<DatosGoodreads>> {
    if (!apiKey || !urlGraphql) {
      return { estado: 'fallo', motivo: 'GOODREADS_API_KEY is not configured.' };
    }

    const respuesta = await json(urlGraphql, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Api-Key': apiKey,
        'User-Agent': NAVEGADOR
      },
      body: JSON.stringify({ query: CONSULTA_GRAPHQL, variables: { id: legacyId } })
    });
    if (respuesta.estado !== 'ok') return respuesta;

    const cuerpo = respuesta.datos as {
      data?: { getBookByLegacyId?: Record<string, unknown> | null };
      errors?: unknown[];
    };
    // Un 200 con `errors` es un fallo del endpoint —clave vencida, esquema
    // cambiado—, no un libro inexistente: tiene que caer al respaldo.
    if (Array.isArray(cuerpo?.errors) && cuerpo.errors.length > 0) {
      return { estado: 'fallo', motivo: 'GraphQL returned errors.' };
    }
    const libro = cuerpo?.data?.getBookByLegacyId;
    if (!libro) return { estado: 'vacio' };

    // En GraphQL los objetos vienen incrustados: no hay refs que seguir.
    return mapearLibro(libro, legacyId, (valor) =>
      valor && typeof valor === 'object' ? (valor as Record<string, unknown>) : null
    );
  }

  /**
   * Respaldo sin clave: la propia página del libro trae el mismo grafo dentro
   * de `__NEXT_DATA__`. Existe porque la X-Api-Key de arriba es una clave fija
   * tomada de un cliente de terceros y va a rotar; esto sobrevive a eso.
   *
   * Cloudflare la corta a las pocas peticiones, así que solo sirve con una
   * caché por delante — nunca como vía principal.
   */
  async function porPagina(legacyId: number): Promise<RespuestaGoodreads<DatosGoodreads>> {
    let html: string;
    try {
      const respuesta = await pedir(`${URL_LIBRO}/${legacyId}`, {
        headers: { 'User-Agent': NAVEGADOR },
        signal: AbortSignal.timeout(TIEMPO_LIMITE_MS)
      });
      if (!respuesta.ok) return { estado: 'fallo', motivo: `HTTP ${respuesta.status} on the page.` };
      html = await respuesta.text();
      if (!html.trim()) return { estado: 'fallo', motivo: 'Empty page (Cloudflare).' };
    } catch (error) {
      return { estado: 'fallo', motivo: error instanceof Error ? error.message : 'Network unavailable.' };
    }

    const marca = html.match(
      /<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/
    );
    if (!marca) return { estado: 'fallo', motivo: 'The page has no __NEXT_DATA__.' };

    let apollo: Record<string, Record<string, unknown>>;
    try {
      const datos = JSON.parse(marca[1]) as {
        props?: { pageProps?: { apolloState?: Record<string, Record<string, unknown>> } };
      };
      apollo = datos.props?.pageProps?.apolloState ?? {};
    } catch {
      return { estado: 'fallo', motivo: '__NEXT_DATA__ ilegible.' };
    }

    // La página trae también los libros relacionados: hay que quedarse con el
    // que corresponde al legacyId pedido, no con el primer `Book:`.
    const libro = Object.entries(apollo)
      .find(([clave, valor]) => clave.startsWith('Book:') && Number(valor.legacyId) === legacyId)
      ?.[1];
    if (!libro) return { estado: 'vacio' };

    /**
     * apolloState está normalizado: las relaciones son `{ __ref: 'clave' }`.
     *
     * Una ref que no resuelve devuelve null y se acabó. NO se cae al primer
     * `Work:` del grafo: la página trae los works del carrusel «Readers also
     * enjoyed», así que ese respaldo leía la valoración de OTRO libro y la
     * guardaba como `ok` durante 30 días. Es mejor no mostrar bloque que
     * mostrar el 4,45 de un libro ajeno.
     */
    function resolver(valor: unknown): Record<string, unknown> | null {
      if (!valor || typeof valor !== 'object') return null;
      const ref = (valor as { __ref?: unknown }).__ref;
      if (typeof ref === 'string') return apollo[ref] ?? null;
      return valor as Record<string, unknown>;
    }

    return mapearLibro(libro, legacyId, resolver);
  }

  async function porLegacyId(legacyId: string): Promise<RespuestaGoodreads<DatosGoodreads>> {
    // El id va a una URL y a una variable GraphQL de tipo Int: si no es un
    // entero, no se sale a la red. `vacio` y no `fallo`: un id local
    // malformado no se arregla reintentando.
    if (!/^\d+$/.test(legacyId)) return { estado: 'vacio' };
    const id = Number(legacyId);
    if (!Number.isSafeInteger(id)) return { estado: 'vacio' };

    const porClave = await porGraphql(id);
    // Solo se cae al respaldo si GraphQL FALLÓ. Un `vacio` es una respuesta
    // válida: Goodreads dice que ese id no existe, y la página diría lo mismo.
    if (porClave.estado !== 'fallo') return porClave;

    return porPagina(id);
  }

  return { autocompletar, porLegacyId };
}
