import { fail } from '@sveltejs/kit';
import { normalizarIsbn } from '$lib/server/catalogo/normalizar';
import { buscarMetadatosPorIsbn } from '$lib/server/enriquecimiento/buscar';
import { resultadoDeConfirmacion } from '$lib/server/enriquecimiento/confirmacion';
import { registrarEscaneo } from '$lib/server/enriquecimiento/ingesta';
import { actualizarEjemplarEscaneado, borrarEjemplarEscaneado } from '$lib/server/ejemplares/escaneo';
import { crearUbicacion, ubicacionesDelHogar } from '$lib/server/ejemplares/ubicaciones';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => ({
  ubicaciones: locals.usuario ? await ubicacionesDelHogar(locals.usuario.hogarId) : []
});

function isbnDe(datos: FormData) {
  return normalizarIsbn(String(datos.get('isbn') ?? ''));
}

function idDe(datos: FormData, campo: string) {
  const id = Number(datos.get(campo));
  return Number.isInteger(id) && id > 0 ? id : null;
}

export const actions: Actions = {
  consultar: async ({ request, locals }) => {
    if (!locals.usuario) return fail(401, { error: 'Sesión caducada.' });
    const datos = await request.formData();
    const isbn = isbnDe(datos);
    const ubicacionId = String(datos.get('ubicacionId') ?? '');
    if (!isbn) return fail(400, { error: 'Escribí o escaneá un ISBN válido.', ubicacionId });
    try {
      const resultado = await buscarMetadatosPorIsbn(isbn);
      if (!resultado) return { paso: 'sin-datos' as const, isbn, ubicacionId };
      return { paso: 'confirmar' as const, isbn, ubicacionId, libro: resultado.libro, tienePortada: resultado.portadaUrl !== null, resultado };
    } catch {
      return { paso: 'sin-datos' as const, isbn, ubicacionId };
    }
  },
  confirmar: async ({ request, locals }) => {
    if (!locals.usuario) return fail(401, { error: 'Sesión caducada.' });
    const datos = await request.formData();
    const isbn = isbnDe(datos);
    const ubicacionEnFormulario = String(datos.get('ubicacionId') ?? '');
    if (!isbn) return fail(400, { error: 'El ISBN ya no es válido.', ubicacionId: ubicacionEnFormulario });
    const previsualizacion = resultadoDeConfirmacion(String(datos.get('metadatos') ?? ''), isbn);
    const sinDatos = datos.get('sinDatos') === '1';
    const conservarPrevisualizacion = (error: string) => fail(400, previsualizacion
      ? {
          paso: 'confirmar' as const, isbn, ubicacionId: ubicacionEnFormulario, error,
          libro: previsualizacion.libro, tienePortada: previsualizacion.portadaUrl !== null, resultado: previsualizacion
        }
      : { paso: 'sin-datos' as const, isbn, ubicacionId: ubicacionEnFormulario, error }
    );
    try {
      const ubicacionId = idDe(datos, 'ubicacionId');
      if (!ubicacionId) return conservarPrevisualizacion('Elegí una ubicación para esta sesión.');
      const resultado = await registrarEscaneo({
        isbn,
        propietarioId: locals.usuario.id,
        ubicacionId,
        notaEjemplar: String(datos.get('notaEjemplar') ?? ''),
        buscar: previsualizacion
          ? async () => previsualizacion
          : sinDatos ? async () => null : undefined
      });
      if (resultado.estado === 'revision') return { paso: 'revision' as const, isbn, ubicacionId: ubicacionEnFormulario };
      return {
        paso: 'esperando' as const,
        ubicacionId: ubicacionEnFormulario,
        mensaje: resultado.enriquecido ? 'Ejemplar guardado.' : 'ISBN guardado para completar después.',
        ejemplar: resultado.estado === 'guardado' ? {
          id: resultado.ejemplarId, isbn, ubicacionId, notaEjemplar: String(datos.get('notaEjemplar') ?? '') || null,
          creado: resultado.creado.toISOString()
        } : null
      };
    } catch (error) {
      return conservarPrevisualizacion(error instanceof Error ? error.message : 'No se pudo guardar el libro.');
    }
  }
  ,
  editarEjemplar: async ({ request, locals }) => {
    if (!locals.usuario) return fail(401, { error: 'Sesión caducada.' });
    const datos = await request.formData();
    const ejemplarId = idDe(datos, 'ejemplarId');
    const ubicacionId = idDe(datos, 'ubicacionId');
    if (!ejemplarId || !ubicacionId) return fail(400, { error: 'Ejemplar o ubicación inválidos.' });
    try {
      const notaEjemplar = String(datos.get('notaEjemplar') ?? '') || null;
      await actualizarEjemplarEscaneado(locals.usuario, ejemplarId, ubicacionId, notaEjemplar);
      return { ejemplarActualizado: { id: ejemplarId, ubicacionId, notaEjemplar } };
    } catch (error) {
      return fail(400, { error: error instanceof Error ? error.message : 'No se pudo editar el ejemplar.' });
    }
  },
  borrarEjemplar: async ({ request, locals }) => {
    if (!locals.usuario) return fail(401, { error: 'Sesión caducada.' });
    const ejemplarId = idDe(await request.formData(), 'ejemplarId');
    if (!ejemplarId) return fail(400, { error: 'Ejemplar inválido.' });
    try {
      await borrarEjemplarEscaneado(locals.usuario, ejemplarId);
      return { ejemplarBorradoId: ejemplarId };
    } catch (error) {
      return fail(400, { error: error instanceof Error ? error.message : 'No se pudo borrar el ejemplar.' });
    }
  },
  crearUbicacion: async ({ request, locals }) => {
    if (!locals.usuario) return fail(401, { error: 'Sesión caducada.' });
    try {
      const creada = await crearUbicacion(locals.usuario, String((await request.formData()).get('nombre') ?? ''));
      return { ubicacionCreada: creada };
    } catch (error) {
      return fail(400, { error: error instanceof Error ? error.message : 'No se pudo crear la ubicación.' });
    }
  }
};
