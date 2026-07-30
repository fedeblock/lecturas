import { fail } from '@sveltejs/kit';
import { normalizarIsbn } from '$lib/server/catalogo/normalizar';
import { buscarMetadatosPorIsbn } from '$lib/server/enriquecimiento/buscar';
import { resultadoDeConfirmacion } from '$lib/server/enriquecimiento/confirmacion';
import { registrarEscaneo } from '$lib/server/enriquecimiento/ingesta';
import { actualizarEjemplarEscaneado, borrarEjemplarEscaneado } from '$lib/server/ejemplares/escaneo';
import { crearSitio, sitiosDeLocalizacion } from '$lib/server/ejemplares/sitios';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => ({
  sitios: locals.usuario ? await sitiosDeLocalizacion(locals.usuario.localizacionId) : []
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
    const sitioId = String(datos.get('sitioId') ?? '');
    if (!isbn) return fail(400, { error: 'Escribí o escaneá un ISBN válido.', sitioId });
    try {
      const resultado = await buscarMetadatosPorIsbn(isbn);
      if (!resultado) return { paso: 'sin-datos' as const, isbn, sitioId };
      return { paso: 'confirmar' as const, isbn, sitioId, libro: resultado.libro, tienePortada: resultado.portadaUrl !== null, resultado };
    } catch {
      return { paso: 'sin-datos' as const, isbn, sitioId };
    }
  },
  confirmar: async ({ request, locals }) => {
    if (!locals.usuario) return fail(401, { error: 'Sesión caducada.' });
    const datos = await request.formData();
    const isbn = isbnDe(datos);
    const sitioEnFormulario = String(datos.get('sitioId') ?? '');
    if (!isbn) return fail(400, { error: 'El ISBN ya no es válido.', sitioId: sitioEnFormulario });
    const previsualizacion = resultadoDeConfirmacion(String(datos.get('metadatos') ?? ''), isbn);
    const sinDatos = datos.get('sinDatos') === '1';
    const conservarPrevisualizacion = (error: string) => fail(400, previsualizacion
      ? {
          paso: 'confirmar' as const, isbn, sitioId: sitioEnFormulario, error,
          libro: previsualizacion.libro, tienePortada: previsualizacion.portadaUrl !== null, resultado: previsualizacion
        }
      : { paso: 'sin-datos' as const, isbn, sitioId: sitioEnFormulario, error }
    );
    try {
      const sitioId = idDe(datos, 'sitioId');
      if (!sitioId) return conservarPrevisualizacion('Elegí un sitio para esta sesión.');
      const resultado = await registrarEscaneo({
        isbn,
        propietarioId: locals.usuario.id,
        sitioId,
        notaEjemplar: String(datos.get('notaEjemplar') ?? ''),
        buscar: previsualizacion
          ? async () => previsualizacion
          : sinDatos ? async () => null : undefined
      });
      if (resultado.estado === 'revision') return { paso: 'revision' as const, isbn, sitioId: sitioEnFormulario };
      return {
        paso: 'esperando' as const,
        sitioId: sitioEnFormulario,
        mensaje: resultado.enriquecido ? 'Ejemplar guardado.' : 'ISBN guardado para completar después.',
        ejemplar: resultado.estado === 'guardado' ? {
          id: resultado.ejemplarId, isbn, sitioId, notaEjemplar: String(datos.get('notaEjemplar') ?? '') || null,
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
    const sitioId = idDe(datos, 'sitioId');
    if (!ejemplarId || !sitioId) return fail(400, { error: 'Ejemplar o sitio inválidos.' });
    try {
      const notaEjemplar = String(datos.get('notaEjemplar') ?? '') || null;
      await actualizarEjemplarEscaneado(locals.usuario, ejemplarId, sitioId, notaEjemplar);
      return { ejemplarActualizado: { id: ejemplarId, sitioId, notaEjemplar } };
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
  crearSitio: async ({ request, locals }) => {
    if (!locals.usuario) return fail(401, { error: 'Sesión caducada.' });
    try {
      const creada = await crearSitio(locals.usuario, String((await request.formData()).get('nombre') ?? ''));
      return { sitioCreado: creada };
    } catch (error) {
      return fail(400, { error: error instanceof Error ? error.message : 'No se pudo crear el sitio.' });
    }
  }
};
