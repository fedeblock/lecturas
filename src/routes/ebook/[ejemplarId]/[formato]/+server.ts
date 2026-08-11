import { error } from '@sveltejs/kit';
import { m } from '$lib/paraglide/messages.js';
import { createReadStream } from 'node:fs';
import { statSync } from 'node:fs';
import { Readable } from 'node:stream';
import { eq } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { ejemplar, edicion } from '$lib/server/db/schema';
import { rutaEbook } from '$lib/server/calibre/archivos';
import type { RequestHandler } from './$types';

const TIPOS: Record<string, string> = {
  epub: 'application/epub+zip',
  mobi: 'application/x-mobipocket-ebook',
  pdf: 'application/pdf',
  fb2: 'application/x-fictionbook+xml',
  azw3: 'application/vnd.amazon.ebook'
};

export const GET: RequestHandler = async ({ params, locals }) => {
  // hooks.server.ts ya redirige a los anónimos, pero una ruta que sirve
  // ficheros comprueba por su cuenta.
  if (!locals.usuario) throw error(401, m.error_necesitas_sesion());

  const id = Number(params.ejemplarId);
  if (!Number.isInteger(id)) throw error(400, m.error_ejemplar_invalido());

  const [fila] = await db
    .select({ calibreBookId: ejemplar.calibreBookId, titulo: edicion.titulo, tipo: ejemplar.tipo })
    .from(ejemplar)
    .innerJoin(edicion, eq(edicion.id, ejemplar.edicionId))
    .where(eq(ejemplar.id, id))
    .limit(1);

  if (!fila || fila.tipo !== 'digital' || !fila.calibreBookId) {
    throw error(404, 'Ese ejemplar no tiene fichero descargable.');
  }

  const ruta = await rutaEbook(process.env.CALIBRE_LIBRARY_PATH!, fila.calibreBookId, params.formato);
  if (!ruta) throw error(404, 'No encontramos el fichero en la biblioteca.');

  const ext = params.formato.toLowerCase();
  const nombre = `${fila.titulo}.${ext}`.replace(/[/\\?%*:|"<>]/g, '-');

  return new Response(Readable.toWeb(createReadStream(ruta)) as ReadableStream, {
    headers: {
      'content-type': TIPOS[ext] ?? 'application/octet-stream',
      'content-length': String(statSync(ruta).size),
      'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(nombre)}`
    }
  });
};
