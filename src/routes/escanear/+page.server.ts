import { fail } from '@sveltejs/kit';
import { normalizarIsbn } from '$lib/server/catalogo/normalizar';
import { buscarMetadatosPorIsbn } from '$lib/server/enriquecimiento/buscar';
import { resultadoDeConfirmacion } from '$lib/server/enriquecimiento/confirmacion';
import { registrarEscaneo } from '$lib/server/enriquecimiento/ingesta';
import type { Actions } from './$types';

function isbnDe(datos: FormData) {
  return normalizarIsbn(String(datos.get('isbn') ?? ''));
}

export const actions: Actions = {
  consultar: async ({ request, locals }) => {
    if (!locals.usuario) return fail(401, { error: 'Sesión caducada.' });
    const isbn = isbnDe(await request.formData());
    if (!isbn) return fail(400, { error: 'Escribí o escaneá un ISBN válido.' });
    try {
      const resultado = await buscarMetadatosPorIsbn(isbn);
      if (!resultado) return { paso: 'sin-datos' as const, isbn };
      return { paso: 'confirmar' as const, isbn, libro: resultado.libro, tienePortada: resultado.portadaUrl !== null, resultado };
    } catch {
      return { paso: 'sin-datos' as const, isbn };
    }
  },
  confirmar: async ({ request, locals }) => {
    if (!locals.usuario) return fail(401, { error: 'Sesión caducada.' });
    const datos = await request.formData();
    const isbn = isbnDe(datos);
    if (!isbn) return fail(400, { error: 'El ISBN ya no es válido.' });
    try {
      const previsualizacion = resultadoDeConfirmacion(String(datos.get('metadatos') ?? ''), isbn);
      const sinDatos = datos.get('sinDatos') === '1';
      const resultado = await registrarEscaneo({
        isbn,
        propietarioId: locals.usuario.id,
        buscar: previsualizacion
          ? async () => previsualizacion
          : sinDatos ? async () => null : undefined
      });
      if (resultado.estado === 'revision') return { paso: 'revision' as const, isbn };
      return { paso: 'esperando' as const, mensaje: resultado.enriquecido ? 'Ejemplar guardado.' : 'ISBN guardado para completar después.' };
    } catch (error) {
      return fail(400, { error: error instanceof Error ? error.message : 'No se pudo guardar el libro.' });
    }
  }
};
