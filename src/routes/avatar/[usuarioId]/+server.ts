import { error } from '@sveltejs/kit';
import { m } from '$lib/paraglide/messages.js';
import { createReadStream, statSync } from 'node:fs';
import { Readable } from 'node:stream';
import { avatarDe } from '$lib/server/perfil';
import { rutaImagenSubida, existeImagenSubida } from '$lib/server/imagenes';
import { directorioAvatares } from '$lib/server/avatares';
import type { RequestHandler } from './$types';

/**
 * Sirve el avatar de un miembro.
 *
 * **Cualquiera con sesión ve el avatar de cualquiera, y es una decisión.** A
 * diferencia de la imagen de una lista —que pasa por `verLista` porque una lista
 * privada ajena no puede filtrarse por el costado—, un avatar es justamente cómo
 * se reconoce a alguien en un préstamo, en una recomendación o al pie de una
 * lista compartida. Ocultarlo entre miembros de la misma casa no protegería nada
 * y rompería las tres pantallas donde aparece.
 *
 * La sesión sí se exige acá y no solo en `hooks.server.ts`: una ruta que sirve
 * ficheros comprueba por su cuenta. Mismo criterio que /portada, /ebook y la
 * imagen de una lista.
 */
export const GET: RequestHandler = async ({ params, locals, setHeaders }) => {
  if (!locals.usuario) throw error(401, m.error_necesitas_sesion());

  const id = Number(params.usuarioId);
  if (!Number.isInteger(id) || id <= 0) throw error(400, m.error_cuenta_invalida());

  const nombre = await avatarDe(id);
  if (!nombre) throw error(404, 'Esa cuenta no tiene avatar.');

  const dir = directorioAvatares();

  // Un avatar que la base cree que existe y el volumen ya no tiene da 404, no un
  // 500: pasa si alguien limpia el volumen a mano.
  if (!existeImagenSubida(nombre, dir)) throw error(404, 'No encontramos el avatar.');
  const ruta = rutaImagenSubida(nombre, dir)!;

  // `private` porque hace falta sesión para pedirlo: una caché compartida no
  // debe guardarlo. Una hora alcanza — al cambiar el avatar cambia el nombre del
  // fichero, pero la URL es la misma, así que el tope es lo que tarda en verse
  // el cambio en una pestaña abierta.
  setHeaders({
    'cache-control': 'private, max-age=3600',
    'content-length': String(statSync(ruta).size)
  });

  return new Response(Readable.toWeb(createReadStream(ruta)) as ReadableStream, {
    headers: { 'content-type': 'image/webp' }
  });
};
