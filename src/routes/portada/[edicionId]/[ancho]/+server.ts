import { error } from '@sveltejs/kit';
import { m } from '$lib/paraglide/messages.js';
import { createReadStream, statSync } from 'node:fs';
import { Readable } from 'node:stream';
import { eq } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { edicion } from '$lib/server/db/schema';
import { miniaturaPortada } from '$lib/server/calibre/portadas';
import { miniaturaPortadaExterna } from '$lib/server/enriquecimiento/portadas';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, locals, setHeaders }) => {
  // `hooks.server.ts` ya redirige a los anónimos, pero una ruta que sirve
  // ficheros comprueba por su cuenta. Mismo criterio que /ebook.
  if (!locals.usuario) throw error(401, m.error_necesitas_sesion());

  const id = Number(params.edicionId);
  const ancho = Number(params.ancho);
  if (!Number.isInteger(id)) throw error(400, m.error_edicion_invalida());

  const [fila] = await db
    .select({ portadaRuta: edicion.portadaRuta, portadaExternaRuta: edicion.portadaExternaRuta })
    .from(edicion)
    .where(eq(edicion.id, id))
    .limit(1);

  if (!fila) throw error(404, 'Esa edición no tiene portada.');

  // Calibre es la fuente preferida si tiene portada: es la imagen elegida por
  // quien administra la biblioteca. La externa solo completa ediciones que
  // Calibre dejó sin imagen o cuyo archivo ya no está disponible.
  const desdeCalibre = fila.portadaRuta
    ? await miniaturaPortada({
        rutaLibreria: process.env.CALIBRE_LIBRARY_PATH!,
        portadaRuta: fila.portadaRuta,
        ancho,
        cacheDir: process.env.PORTADAS_CACHE_PATH!
      })
    : null;
  const miniatura = desdeCalibre ?? (fila.portadaExternaRuta
    ? await miniaturaPortadaExterna({
        portada: fila.portadaExternaRuta,
        ancho,
        directorio: process.env.PORTADAS_EXTERNAS_CACHE_PATH ?? '.cache/portadas-externas'
      })
    : null);

  // Un ancho fuera de la lista blanca y una portada que ya no está dan lo
  // mismo a propósito: ninguno de los dos es información que valga la pena
  // distinguir para quien pide, y separarlos solo daría una sonda gratis.
  if (!miniatura) throw error(404, 'No encontramos la portada.');

  // `immutable` es seguro porque el nombre del fichero en caché incluye el
  // mtime y el tamaño del original: si la portada cambia en Calibre, la URL
  // sigue siendo la misma pero el contenido servido sale de otra clave. Por
  // eso el max-age es corto pese al `immutable`: la URL no lleva la versión.
  setHeaders({
    'cache-control': 'private, max-age=3600',
    'content-length': String(statSync(miniatura).size)
  });

  return new Response(Readable.toWeb(createReadStream(miniatura)) as ReadableStream, {
    headers: { 'content-type': 'image/webp' }
  });
};
