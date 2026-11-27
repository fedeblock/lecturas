import { error } from '@sveltejs/kit';
import { m } from '$lib/paraglide/messages.js';
import { createReadStream } from 'node:fs';
import { statSync } from 'node:fs';
import { Readable } from 'node:stream';
import { eq } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { ejemplar, edicion } from '$lib/server/db/schema';
import { rutaEbook, nombreFichero } from '$lib/server/calibre/archivos';

import { TIPOS_EBOOK } from './tipos';

export async function respuestaEbook(opciones: { ejemplarId: number; formato: string; metodo: 'GET' | 'HEAD' }): Promise<Response> {
  const id = opciones.ejemplarId;
  const [fila] = await db
    .select({ calibreBookId: ejemplar.calibreBookId, titulo: edicion.titulo, tipo: ejemplar.tipo })
    .from(ejemplar)
    .innerJoin(edicion, eq(edicion.id, ejemplar.edicionId))
    .where(eq(ejemplar.id, id))
    .limit(1);

  if (!fila || fila.tipo !== 'digital' || !fila.calibreBookId) {
    throw error(404, m.ruta_sin_descargable());
  }

  const ruta = await rutaEbook(process.env.CALIBRE_LIBRARY_PATH!, fila.calibreBookId, opciones.formato);
  if (!ruta) throw error(404, m.ruta_fichero_no_encontrado());

  const ext = opciones.formato.toLowerCase();
  const nombre = nombreFichero(fila.titulo, ext);

  return new Response(opciones.metodo === 'HEAD' ? null : Readable.toWeb(createReadStream(ruta)) as ReadableStream, {
    headers: {
      'content-type': TIPOS_EBOOK[ext.toUpperCase()] ?? 'application/octet-stream',
      'content-length': String(statSync(ruta).size),
      'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(nombre)}`
    }
  });
}
