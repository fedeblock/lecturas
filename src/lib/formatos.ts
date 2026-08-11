import { getLocale } from '$lib/paraglide/runtime.js';

/**
 * Números y fechas en el idioma que se esté viendo.
 *
 * El idioma de la interfaz es `es` o `en`; para formatear hace falta una
 * etiqueta BCP-47, que además elige VARIANTE: `es-AR` pone punto de miles y
 * escribe «10 de agosto», `es-ES` coincide en casi todo pero no es lo que esta
 * casa habla. La correspondencia vive acá y en un solo sitio.
 *
 * Antes estaba clavada en dieciséis llamadas repartidas por diez archivos, y
 * quince decían `es-AR` mientras `escanear/+page.svelte` decía `es-ES`. Esa
 * discrepancia no la había decidido nadie.
 */
const ETIQUETA: Record<string, string> = {
  es: 'es-AR',
  en: 'en-US'
};

/** La etiqueta BCP-47 del idioma activo. */
export function etiquetaLocal(): string {
  return ETIQUETA[getLocale()] ?? ETIQUETA.es!;
}

/**
 * «1.846» en castellano, «1,846» en inglés.
 *
 * Vivía en `actividad-frase.ts` y se exportaba desde ahí porque el componente
 * del muro dibujaba la otra mitad de la misma frase. Ahora la usan también los
 * conteos de Explorar y la recepción de la ficha, así que vive donde no hay que
 * importar el muro para contar algo.
 */
export function cifra(n: number): string {
  return n.toLocaleString(etiquetaLocal());
}

/**
 * «4,2» en castellano, «4.2» en inglés.
 *
 * Existe porque el separador decimal estaba escrito a mano en cinco sitios como
 * `toFixed(1).replace('.', ',')`, y esa forma es invisible para cualquier
 * búsqueda de `es-AR` o de `Intl`: el barrido de formatos no la encontró, y en
 * inglés las cinco decían «4,2».
 *
 * `minimumFractionDigits` además de `maximum`: sin él, `4.0` sale «4» y la media
 * de una casa quedaría con una cifra menos que la de al lado.
 */
export function decimal(n: number, digitos = 1): string {
  return n.toLocaleString(etiquetaLocal(), {
    minimumFractionDigits: digitos,
    maximumFractionDigits: digitos
  });
}

/**
 * Una fecha en el idioma activo.
 *
 * Las OPCIONES siguen siendo de quien llama —hay al menos cinco formas distintas
 * en la app, de «10 de agosto» a la fecha con hora del panel— porque cuál usar
 * es una decisión de la pantalla. Lo único que se centraliza es el idioma.
 */
export function fecha(d: Date | string | number, opciones?: Intl.DateTimeFormatOptions): string {
  return new Date(d).toLocaleDateString(etiquetaLocal(), opciones);
}

/** Fecha y hora juntas, para el panel de administración. */
export function fechaYHora(d: Date | string | number, opciones: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat(etiquetaLocal(), opciones).format(new Date(d));
}
