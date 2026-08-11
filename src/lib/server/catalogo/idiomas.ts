/*
 * i18n-resuelto: acá no hay interfaz.
 *
 * Es la tabla que traduce los códigos de idioma que devuelven los proveedores
 * bibliográficos a la ISO 639-2 que guarda `edicion.idioma`. Son códigos, no
 * nombres para leer: los nombres legibles viven en `$lib/idiomas`, y esos sí
 * están traducidos.
 */
/**
 * De lo que dice un proveedor al código de idioma que guarda el catálogo.
 *
 * Existe porque `edicion.idioma` no es decorativo: `resolver` empareja
 * ediciones por (título, autor, IDIOMA), así que un idioma inventado no se
 * queda en una etiqueta mal puesta — funde el libro con otra edición y hace
 * que `altaLibro` descarte el ISBN que se acaba de escanear.
 *
 * Cada proveedor lo dice a su manera: Open Library manda `/languages/spa`,
 * Inventaire un id de Wikidata, Google Books dos letras (`es`, `nl`) y
 * Goodreads el NOMBRE en inglés («Spanish; Castilian»). Los adaptadores nuevos
 * comparten esta traducción para no contradecirse entre sí: que la identidad
 * de una edición dependa de qué proveedor contestó primero es exactamente el
 * defecto que esto evita.
 */

/** Sin determinar. Es un código ISO 639-2 de verdad, no un valor centinela. */
export const IDIOMA_DESCONOCIDO = 'und';

/**
 * Dos letras (ISO 639-1) a tres (ISO 639-2).
 *
 * No pretende ser la tabla completa: cubre lo que hay en esta biblioteca y los
 * vecinos que aparecerían al sumar un libro suelto, que es el mismo criterio
 * que sigue `$lib/idiomas` para los nombres. Lo que no está cae a
 * `IDIOMA_DESCONOCIDO`, que es honesto; lo que NO puede hacer es caer a `spa`.
 */
const DOS_A_TRES: Record<string, string> = {
  es: 'spa', en: 'eng', fr: 'fra', de: 'deu', it: 'ita', pt: 'por',
  ca: 'cat', gl: 'glg', eu: 'eus', nl: 'nld', da: 'dan', sv: 'swe',
  no: 'nor', fi: 'fin', is: 'isl', pl: 'pol', cs: 'ces', ru: 'rus',
  uk: 'ukr', el: 'ell', tr: 'tur', ar: 'ara', he: 'heb', ja: 'jpn',
  zh: 'zho', ko: 'kor', hi: 'hin', la: 'lat', ro: 'ron', hu: 'hun'
};

/**
 * El NOMBRE en inglés al código. Es lo que publica Goodreads en
 * `details.language.name`, y usa la lista de nombres de la ISO 639-2, donde un
 * idioma puede traer variantes separadas por «;» («Spanish; Castilian»).
 */
const NOMBRE_A_TRES: Record<string, string> = {
  spanish: 'spa', castilian: 'spa', english: 'eng', french: 'fra',
  german: 'deu', italian: 'ita', portuguese: 'por', catalan: 'cat',
  valencian: 'cat', galician: 'glg', basque: 'eus', dutch: 'nld',
  flemish: 'nld', danish: 'dan', swedish: 'swe', norwegian: 'nor',
  finnish: 'fin', icelandic: 'isl', polish: 'pol', czech: 'ces',
  russian: 'rus', ukrainian: 'ukr', greek: 'ell', turkish: 'tur',
  arabic: 'ara', hebrew: 'heb', japanese: 'jpn', chinese: 'zho',
  korean: 'kor', hindi: 'hin', latin: 'lat', romanian: 'ron',
  hungarian: 'hun'
};

/**
 * El código de un idioma que el proveedor dio como CÓDIGO.
 *
 * Un código de tres letras pasa tal cual —igual que hace `open-library.ts`, y
 * a propósito: la ISO 639-2 tiene variantes bibliográficas y terminológicas
 * (`fre`/`fra`, `ger`/`deu`) y las dos son válidas; `$lib/idiomas` nombra las
 * dos. Reescribirlas acá sería inventar precisión que no tenemos.
 */
export function codigoDeIdioma(valor: string | null | undefined): string {
  const bruto = valor?.trim().toLowerCase();
  if (!bruto) return IDIOMA_DESCONOCIDO;
  if (/^[a-z]{3}$/.test(bruto)) return bruto;
  return DOS_A_TRES[bruto] ?? IDIOMA_DESCONOCIDO;
}

/**
 * El código de un idioma que el proveedor dio como NOMBRE en inglés.
 *
 * Se prueban todas las variantes separadas por «;» porque la primera no
 * siempre es la que conocemos: «Dutch; Flemish» y «Spanish; Castilian» se
 * resuelven por la primera, pero la lista de la ISO no promete ese orden.
 */
export function codigoDeNombreDeIdioma(valor: string | null | undefined): string {
  const bruto = valor?.trim().toLowerCase();
  if (!bruto) return IDIOMA_DESCONOCIDO;
  for (const parte of bruto.split(';')) {
    // «Greek, Modern (1453-)»: se corta en la coma y en el paréntesis.
    const limpio = parte.split(/[,(]/)[0].trim();
    const codigo = NOMBRE_A_TRES[limpio];
    if (codigo) return codigo;
  }
  return IDIOMA_DESCONOCIDO;
}
