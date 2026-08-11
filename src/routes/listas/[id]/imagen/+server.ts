import { error } from '@sveltejs/kit';
import { m } from '$lib/paraglide/messages.js';
import { createReadStream, statSync } from 'node:fs';
import { Readable } from 'node:stream';
import { verLista } from '$lib/server/social/listas';
import { rutaImagenSubida, existeImagenSubida } from '$lib/server/imagenes';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, locals, setHeaders }) => {
  // `hooks.server.ts` ya redirige a los anónimos, pero una ruta que sirve
  // ficheros comprueba por su cuenta. Mismo criterio que /portada y /ebook.
  if (!locals.usuario) throw error(401, m.error_necesitas_sesion());

  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) throw error(400, m.error_lista_invalida());

  // `verLista` aplica la regla de visibilidad, y por eso se usa acá en vez de
  // leer la fila directamente: la imagen de una lista privada ajena no puede
  // ser una filtración por el costado de la pantalla que sí comprueba.
  const vista = await verLista(locals.usuario, id);
  if (!vista?.lista.imagenRuta) throw error(404, 'Esa lista no tiene imagen.');

  const dir = process.env.LISTAS_IMAGENES_PATH;
  if (!dir) throw error(500, 'LISTAS_IMAGENES_PATH is missing from the environment.');

  // Una imagen que la base cree que existe y el volumen ya no tiene da 404,
  // no un 500: pasa si alguien limpia el volumen a mano.
  if (!existeImagenSubida(vista.lista.imagenRuta, dir)) {
    throw error(404, 'No encontramos la imagen.');
  }
  const ruta = rutaImagenSubida(vista.lista.imagenRuta, dir)!;

  // `private` y no `public`: quién puede verla depende de quién pregunta, así
  // que una caché compartida no debe guardarla.
  setHeaders({
    'cache-control': 'private, max-age=3600',
    'content-length': String(statSync(ruta).size)
  });

  return new Response(Readable.toWeb(createReadStream(ruta)) as ReadableStream, {
    headers: { 'content-type': 'image/webp' }
  });
};
