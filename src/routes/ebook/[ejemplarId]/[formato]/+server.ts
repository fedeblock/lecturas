import { error } from '@sveltejs/kit';
import { m } from '$lib/paraglide/messages.js';
import { respuestaEbook } from '$lib/server/calibre/descarga';
import type { RequestHandler } from './$types';
const servir: RequestHandler = async ({ params, locals, request }) => {
  if (!locals.usuario) error(401, m.error_necesitas_sesion());
  const id = Number(params.ejemplarId);
  if (!Number.isInteger(id)) error(400, m.error_ejemplar_invalido());
  return respuestaEbook({ ejemplarId: id, formato: params.formato, metodo: request.method === 'HEAD' ? 'HEAD' : 'GET' });
};
export const GET = servir;
export const HEAD = servir;
