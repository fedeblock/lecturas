import { error, json } from '@sveltejs/kit';
import { m } from '$lib/paraglide/messages.js';
import { eq } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { ejemplar } from '$lib/server/db/schema';
import { guardarPosicion } from '$lib/server/lecturas/posicion';
import { formatoParaLeer } from '$lib/lector/formatos';
import type { RequestHandler } from './$types';

/**
 * Dónde se quedó leyendo quien pide.
 *
 * Es un `+server.ts` y no una acción de formulario porque el guardado que más
 * importa —el del cierre de la pestaña— lo manda `navigator.sendBeacon`, que
 * no admite cabeceras: manda un `Blob` tipado `application/json` y nada más.
 * Una acción de SvelteKit espera `FormData`.
 */
export const POST: RequestHandler = async ({ params, request, locals }) => {
  if (!locals.usuario) error(401, m.error_necesitas_sesion());

  const id = Number(params.ejemplarId);
  if (!Number.isInteger(id) || id <= 0) error(400, m.error_ejemplar_invalido());

  let cuerpo: unknown;
  try {
    cuerpo = await request.json();
  } catch {
    // Un beacon con el cuerpo cortado a mitad de camino llega acá. No es un
    // error del servidor y no debería verse como uno.
    error(400, 'El cuerpo no es JSON.');
  }

  const { cfi, fraccion } = (cuerpo ?? {}) as { cfi?: unknown; fraccion?: unknown };
  if (typeof cfi !== 'string' || typeof fraccion !== 'number') {
    error(400, 'Faltan la posición o la fracción.');
  }

  // La edición sale del ejemplar y no del cuerpo a propósito: si viniera de
  // fuera, cualquiera podría escribir una posición sobre una edición ajena a
  // lo que está leyendo. El formato, por el mismo motivo.
  const [fila] = await db
    .select({ edicionId: ejemplar.edicionId, tipo: ejemplar.tipo, formatos: ejemplar.formatos })
    .from(ejemplar)
    .where(eq(ejemplar.id, id))
    .limit(1);

  if (!fila || fila.tipo !== 'digital') error(404, m.ruta_ejemplar_sin_fichero());

  const elegido = formatoParaLeer(fila.formatos);
  if (!elegido) error(404, 'Ese ejemplar no tiene ningún formato que el lector abra.');

  try {
    await guardarPosicion(locals.usuario.id, fila.edicionId, elegido.formato.toUpperCase(), {
      cfi,
      fraccion: Math.round(fraccion)
    });
  } catch (e) {
    // Las negativas de `guardarPosicion` ya vienen redactadas en español.
    error(400, e instanceof Error ? e.message : 'No se pudo guardar la posición.');
  }

  return json({ ok: true });
};
