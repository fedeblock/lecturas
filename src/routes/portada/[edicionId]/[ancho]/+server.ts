import { error } from '@sveltejs/kit';
import { m } from '$lib/paraglide/messages.js';
import { respuestaPortada } from '$lib/server/portadas/respuesta';
import type { RequestHandler } from './$types';
const servir: RequestHandler = async ({ params, locals, request }) => {
  if (!locals.usuario) error(401, m.error_necesitas_sesion());
  const id = Number(params.edicionId);
  if (!Number.isInteger(id)) error(400, m.error_edicion_invalida());
  return respuestaPortada({ edicionId: id, ancho: Number(params.ancho), formato: 'webp', metodo: request.method === 'HEAD' ? 'HEAD' : 'GET' });
};
export const GET = servir;
export const HEAD = servir;
