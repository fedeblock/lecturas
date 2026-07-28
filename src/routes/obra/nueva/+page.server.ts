import { fail, redirect } from '@sveltejs/kit';
import { and, eq, asc } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { ubicacion, ejemplar } from '$lib/server/db/schema';
import { resolver, altaLibro, type LibroEntrante } from '$lib/server/catalogo/resolver';
import type { Actions, PageServerLoad } from './$types';

// Number(null) es 0 y Number.isInteger(0) es true: exigir > 0 descarta un
// campo ausente además de negativos, ya que los ids son seriales de Postgres.
function idPositivo(valor: FormDataEntryValue | null): number | null {
  const n = Number(valor);
  return Number.isInteger(n) && n > 0 ? n : null;
}

export const load: PageServerLoad = async ({ locals }) => {
  const u = locals.usuario!;
  const ubicaciones = await db
    .select({ id: ubicacion.id, nombre: ubicacion.nombre })
    .from(ubicacion)
    .where(eq(ubicacion.hogarId, u.hogarId))
    .orderBy(asc(ubicacion.orden), asc(ubicacion.nombre));

  return { ubicaciones };
};

export const actions: Actions = {
  default: async ({ request, locals }) => {
    if (!locals.usuario) {
      return fail(401, { error: 'Sesión caducada.', titulo: '', autorNombre: '', idioma: '', isbn: null });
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
    const ubicacionId = idPositivo(datos.get('ubicacionId'));

    if (!titulo || !autorNombre) {
      return fail(400, { error: 'Completá el título y el autor.', titulo, autorNombre, idioma, isbn });
    }

    // Un alta manual solo puede ubicar un ejemplar en una ubicación del
    // propio hogar: sin este chequeo, un id de otra casa pasaría el
    // idPositivo (que solo valida "entero positivo") y quedaría un ejemplar
    // apuntando a un estante ajeno.
    if (ubicacionId !== null) {
      const [valida] = await db
        .select({ id: ubicacion.id })
        .from(ubicacion)
        .where(and(eq(ubicacion.id, ubicacionId), eq(ubicacion.hogarId, locals.usuario.hogarId)))
        .limit(1);
      if (!valida) return fail(400, { error: 'Ubicación inválida.', titulo, autorNombre, idioma, isbn });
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
          error: 'Ese libro quedó pendiente de revisión: se parece demasiado a uno ya existente.',
          titulo, autorNombre, idioma, isbn
        });
      }

      await db.insert(ejemplar).values({
        edicionId: alta.edicionId,
        propietarioId: locals.usuario.id,
        tipo: 'fisico',
        ubicacionId: ubicacionId ?? undefined
      });

      obraId = alta.obraId;
    } catch (e) {
      return fail(400, { error: e instanceof Error ? e.message : 'No se pudo guardar el libro.', titulo, autorNombre, idioma, isbn });
    }

    redirect(303, `/obra/${obraId}`);
  }
};
