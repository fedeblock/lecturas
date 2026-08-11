import { fail, redirect } from '@sveltejs/kit';
import { m } from '$lib/paraglide/messages.js';
import { and, eq } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { sitio, ejemplar } from '$lib/server/db/schema';
import { sitiosDeLocalizacion } from '$lib/server/ejemplares/sitios';
import { resolver, altaLibro, type LibroEntrante } from '$lib/server/catalogo/resolver';
import type { Actions, PageServerLoad } from './$types';

// Number(null) es 0 y Number.isInteger(0) es true: exigir > 0 descarta un
// campo ausente además de negativos, ya que los ids son seriales de Postgres.
function idPositivo(valor: FormDataEntryValue | null): number | null {
  const n = Number(valor);
  return Number.isInteger(n) && n > 0 ? n : null;
}

export const load: PageServerLoad = async ({ locals }) => ({
  sitios: await sitiosDeLocalizacion(locals.usuario!.localizacionId)
});

export const actions: Actions = {
  default: async ({ request, locals }) => {
    if (!locals.usuario) {
      return fail(401, { error: m.error_sesion_caducada(), titulo: '', autorNombre: '', idioma: '', isbn: null });
    }
    const datos = await request.formData();

    const titulo = String(datos.get('titulo') ?? '').trim();
    const autorNombre = String(datos.get('autor') ?? '').trim();
    // 'spa', no 'es': es el código que usan el esquema (`edicion.idioma` por
    // defecto), el lector de Calibre y el mapeo del CSV. El resolvedor compara
    // `idioma` por igualdad exacta, así que un alta manual en 'es' nunca
    // reconocería su gemelo de Calibre y crearía una edición duplicada.
    const idioma = String(datos.get('idioma') ?? '').trim() || 'spa';
    const isbn = String(datos.get('isbn') ?? '').trim() || null;
    const sitioId = idPositivo(datos.get('sitioId'));

    if (!titulo || !autorNombre) {
      return fail(400, { error: m.ruta_completa_titulo_autor(), titulo, autorNombre, idioma, isbn });
    }

    // Un alta manual solo puede ubicar un ejemplar en un sitio del
    // propio localizacion: sin este chequeo, un id de otra casa pasaría el
    // idPositivo (que solo valida "entero positivo") y quedaría un ejemplar
    // apuntando a un estante ajeno.
    if (sitioId !== null) {
      const [valida] = await db
        .select({ id: sitio.id })
        .from(sitio)
        .where(and(eq(sitio.id, sitioId), eq(sitio.localizacionId, locals.usuario.localizacionId)))
        .limit(1);
      if (!valida) return fail(400, { error: m.error_sitio_invalido(), titulo, autorNombre, idioma, isbn });
    }

    const libro: LibroEntrante = {
      titulo,
      autores: [autorNombre],
      idioma,
      isbn,
      fuente: 'manual'
    };

    let obraId: number;
    try {
      const resolucion = await resolver(libro);
      const alta = await altaLibro(libro, resolucion);

      // altaLibro devuelve null cuando el caso quedó en la cola de revisión
      // (p. ej. ISBN ya usado con otro título, o título+autor muy parecidos
      // a algo existente): el libro NO entra al catálogo todavía, así que acá
      // no hay obra a la que redirigir.
      if (!alta) {
        return fail(400, {
          error: m.ruta_pendiente_revision(),
          titulo, autorNombre, idioma, isbn
        });
      }

      await db.insert(ejemplar).values({
        edicionId: alta.edicionId,
        propietarioId: locals.usuario.id,
        tipo: 'fisico',
        sitioId: sitioId ?? undefined
      });

      obraId = alta.obraId;
    } catch (e) {
      return fail(400, { error: e instanceof Error ? e.message : m.ruta_error_guardar_libro(), titulo, autorNombre, idioma, isbn });
    }

    redirect(303, `/obra/${obraId}`);
  }
};
