import { redirect } from '@sveltejs/kit';
import { unaAlAzar } from '$lib/server/explorar/consultas';
import { filtrosDeAzar } from '$lib/server/explorar/pantalla';
import type { RequestHandler } from './$types';

/**
 * «Al azar»: abre un libro cualquiera de los que quedaron con los filtros
 * puestos. Con miles de libros y ninguna gana en particular, es la salida más
 * honesta del catálogo.
 *
 * Es un endpoint y no una página porque no tiene nada que dibujar: entra, elige
 * y redirige. Va con 302 —no 307— para que volver atrás no vuelva a sortear: el
 * navegador reemplaza la entrada en vez de repetir la petición.
 */
export const GET: RequestHandler = async ({ url }) => {
  // La sesión ya la exige `hooks.server.ts` para toda ruta que no sea pública.
  const obraId = await unaAlAzar(filtrosDeAzar(url));

  // Sin ningún libro que sortear se vuelve al índice de donde se vino, no a un
  // 404: no es que la URL esté mal, es que los filtros no dejaron nada.
  if (obraId === null) redirect(302, '/explorar/etiqueta');
  redirect(302, `/obra/${obraId}`);
};
