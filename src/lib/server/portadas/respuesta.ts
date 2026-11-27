import { error } from '@sveltejs/kit';
import { m } from '$lib/paraglide/messages.js';
import { createReadStream, statSync } from 'node:fs';
import { Readable } from 'node:stream';
import { eq } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { edicion } from '$lib/server/db/schema';
import { miniaturaPortada } from '$lib/server/calibre/portadas';
import { miniaturaPortadaExterna } from '$lib/server/enriquecimiento/portadas';

export async function respuestaPortada(opciones: { edicionId: number; ancho: number; formato: 'webp' | 'jpeg'; metodo: 'GET' | 'HEAD' }): Promise<Response> {
  const { edicionId: id, ancho, formato } = opciones;
  const [fila] = await db
    .select({ portadaRuta: edicion.portadaRuta, portadaExternaRuta: edicion.portadaExternaRuta })
    .from(edicion)
    .where(eq(edicion.id, id))
    .limit(1);

  if (!fila) throw error(404, m.ruta_edicion_sin_portada());

  // Calibre es la fuente preferida si tiene portada: es la imagen elegida por
  // quien administra la biblioteca. La externa solo completa ediciones que
  // Calibre dejó sin imagen o cuyo archivo ya no está disponible.
  const desdeCalibre = fila.portadaRuta
    ? await miniaturaPortada({
        rutaLibreria: process.env.CALIBRE_LIBRARY_PATH!,
        portadaRuta: fila.portadaRuta,
        ancho,
        formato,
        cacheDir: process.env.PORTADAS_CACHE_PATH!
      })
    : null;
  const miniatura = desdeCalibre ?? (fila.portadaExternaRuta
    ? await miniaturaPortadaExterna({
        portada: fila.portadaExternaRuta,
        ancho,
        formato,
        directorio: process.env.PORTADAS_EXTERNAS_CACHE_PATH ?? '.cache/portadas-externas'
      })
    : null);

  // Un ancho fuera de la lista blanca y una portada que ya no está dan lo
  // mismo a propósito: ninguno de los dos es información que valga la pena
  // distinguir para quien pide, y separarlos solo daría una sonda gratis.
  if (!miniatura) throw error(404, m.ruta_portada_no_encontrada());

  return new Response(opciones.metodo === 'HEAD' ? null : Readable.toWeb(createReadStream(miniatura)) as ReadableStream, {
    headers: {
      'cache-control': formato === 'jpeg' ? 'private, max-age=0, must-revalidate' : 'private, max-age=3600',
      'content-length': String(statSync(miniatura).size),
      'content-type': formato === 'jpeg' ? 'image/jpeg' : 'image/webp'
    }
  });
}
