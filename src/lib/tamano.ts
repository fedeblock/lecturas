import { decimal } from '$lib/formatos';

const KB = 1024;
const MB = KB * 1024;

/**
 * Tamaño de fichero legible, o `null` si no se sabe.
 *
 * Devuelve `null` tanto para 0 como para ausente, a propósito: un ebook de 0
 * bytes no existe: Calibre tiene una fila así en una biblioteca real, y las
 * filas migradas desde la columna de texto vieja llegan sin tamaño. Pintar
 * "0 B" en cualquiera de los dos casos afirmaría algo falso sobre el fichero;
 * `null` deja que la interfaz diga "tamaño desconocido".
 */
export function formatearTamano(bytes: number | null | undefined): string | null {
  if (!bytes || bytes <= 0) return null;
  if (bytes < KB) return `${bytes} B`;
  if (bytes < MB) return `${Math.round(bytes / KB)} KB`;
  return `${decimal(bytes / MB)} MB`;
}
