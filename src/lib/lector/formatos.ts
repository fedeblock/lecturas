/**
 * Qué fichero de un ejemplar abre el lector del navegador.
 *
 * Vive fuera de `$lib/server` porque no toca la base ni el disco: lo usan el
 * `load` de la ficha y el del lector, y es una decisión pura sobre una lista.
 */

/** La forma de `ejemplar.formatos`, repetida acá para no importar del servidor. */
export type FormatoDisponible = { formato: string; bytes: number | null };

/**
 * Los tres formatos que foliate-js abre en esta aplicación. Cubren 1932 de los
 * 2105 ficheros de la biblioteca.
 *
 * PDF queda fuera: es otro visor, otra API y otro modelo de página, y son los
 * ficheros más pesados (11,5 MB de media). Siguen con su botón de descarga.
 *
 * AZW3 también, y no por imposible: lo abriría el mismo backend que MOBI. Es
 * que la biblioteca no tiene ninguno con el que comprobarlo, y ofrecer un
 * formato que nadie probó es prometer de más.
 */
const LEGIBLES = new Set(['EPUB', 'MOBI', 'FB2']);

export function esLegible(formato: string): boolean {
  return LEGIBLES.has(formato.toUpperCase());
}

/**
 * El formato con el que se abre el libro, o null si ninguno sirve.
 *
 * **El primero legible de la lista, sin más criterio.** La lista ya viene
 * ordenada por preferencia de lectura desde `ordenarFormatos`, que corre al
 * leer Calibre; volver a ordenar acá sería tener dos opiniones sobre lo mismo.
 *
 * Que sea determinista no es un detalle: la posición de lectura se guarda por
 * formato (`posicion_lectura`), así que una elección que cambiara sola abriría
 * el libro en un sitio distinto sin que nadie hubiera hecho nada.
 */
export function formatoParaLeer(
  formatos: FormatoDisponible[] | null | undefined
): FormatoDisponible | null {
  return formatos?.find((f) => esLegible(f.formato)) ?? null;
}
