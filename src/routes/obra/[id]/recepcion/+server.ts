import { error, json } from '@sveltejs/kit';
import { m } from '$lib/paraglide/messages.js';
import { refrescarUnaVez } from '$lib/server/goodreads';
import type { RequestHandler } from './$types';

/**
 * Refresca la recepción de una obra y devuelve lo que haya quedado.
 *
 * Existe para sacar la consulta a Goodreads del `load` de la ficha. Con el
 * refresco allá, `data-sveltekit-preload-data="hover"` lo disparaba con solo
 * pasar el mouse por una grilla de portadas: decenas de peticiones a un
 * tercero por fichas que nadie llegó a abrir, y el rate-limit resultante
 * dejaba la caché llena de filas en `error`.
 *
 * Acá lo pide la página ya montada, así que hay como máximo una consulta por
 * ficha efectivamente vista. `refrescarUnaVez` deduplica las simultáneas y
 * respeta `GOODREADS_DESACTIVADO`.
 */
export const GET: RequestHandler = async ({ params, locals }) => {
  if (!locals.usuario) error(401, m.error_sesion_caducada());

  const obraId = Number(params.id);
  if (!Number.isInteger(obraId) || obraId <= 0) error(400, m.error_obra_invalida());

  // `refrescarUnaVez` no lanza: un fallo de Goodreads devuelve null y la
  // página se queda como estaba.
  return json({ recepcion: await refrescarUnaVez(obraId) });
};
