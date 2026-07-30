import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

/**
 * El hub de seis facetas ya no existe: era un menú de menús que no mostraba ni
 * un título, y su trabajo lo hace ahora el Segmentado que va arriba de la propia
 * pantalla de Explorar.
 *
 * Queda como redirección porque la URL está en marcadores, en el enlace de
 * «Temas» del inicio y en el historial de todos. Abre en etiqueta: es la
 * respuesta a «no sé qué leer», y el activo más desaprovechado del catálogo
 * —1288 etiquetas distintas sobre 1662 libros.
 *
 * 307 y no 301: qué faceta abre primero es una decisión de diseño que puede
 * cambiar, y un permanente se queda cacheado en el navegador de cada uno.
 * Los enlaces internos apuntan directo a `/explorar/etiqueta` para no pagar
 * el salto.
 */
export const GET: RequestHandler = ({ url }) => {
  redirect(307, `/explorar/etiqueta${url.search}`);
};
