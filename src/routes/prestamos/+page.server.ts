import { fail } from '@sveltejs/kit';
import {
  prestamosAbiertos, prestamosDevueltos, devolver, traspasar, borrarPrestamo
} from '$lib/server/ejemplares/prestamos';
import { miembrosDelHogar } from '$lib/server/social/miembros';
import type { Actions, PageServerLoad } from './$types';

// Number(null) es 0 y Number.isInteger(0) es true, así que exigir solo
// "entero" dejaría pasar un campo ausente. Los ids de esta app son seriales
// de Postgres (empiezan en 1): pedir > 0 descarta ausente, '0' y negativos.
function idPositivo(valor: FormDataEntryValue | null): number | null {
  const n = Number(valor);
  return Number.isInteger(n) && n > 0 ? n : null;
}

export const load: PageServerLoad = async ({ locals }) => {
  const [prestamos, devueltos, miembros] = await Promise.all([
    prestamosAbiertos(),
    prestamosDevueltos(),
    locals.usuario ? miembrosDelHogar(locals.usuario) : Promise.resolve([])
  ]);
  return { prestamos, devueltos, miembros };
};

export const actions: Actions = {
  devolver: async ({ request, locals }) => {
    if (!locals.usuario) return fail(401, { error: 'Sesión caducada.' });
    const datos = await request.formData();
    const ejemplarId = idPositivo(datos.get('ejemplarId'));
    if (ejemplarId === null) return fail(400, { error: 'Ejemplar inválido.' });

    try {
      await devolver(locals.usuario, ejemplarId);
    } catch (e) {
      return fail(400, { error: e instanceof Error ? e.message : 'No se pudo devolver el ejemplar.' });
    }
    return { devuelto: true };
  },

  // El libro pasó de quien lo tenía a otra persona sin volver a casa.
  traspasar: async ({ request, locals }) => {
    if (!locals.usuario) return fail(401, { error: 'Sesión caducada.' });
    const datos = await request.formData();
    const ejemplarId = idPositivo(datos.get('ejemplarId'));
    if (ejemplarId === null) return fail(400, { error: 'Ejemplar inválido.' });

    try {
      await traspasar(
        locals.usuario,
        ejemplarId,
        {
          usuarioId: idPositivo(datos.get('destinoUsuarioId')) ?? undefined,
          texto: String(datos.get('destinoTexto') ?? '')
        },
        String(datos.get('nota') ?? '') || undefined
      );
    } catch (e) {
      return fail(400, { error: e instanceof Error ? e.message : 'No se pudo pasar el ejemplar.' });
    }
    return { traspasado: true };
  },

  // Borra el préstamo del registro. Es lo único de esta pantalla que destruye algo.
  borrar: async ({ request, locals }) => {
    if (!locals.usuario) return fail(401, { error: 'Sesión caducada.' });
    const datos = await request.formData();
    const prestamoId = idPositivo(datos.get('prestamoId'));
    if (prestamoId === null) return fail(400, { error: 'Préstamo inválido.' });

    try {
      await borrarPrestamo(locals.usuario, prestamoId);
    } catch (e) {
      return fail(400, { error: e instanceof Error ? e.message : 'No se pudo borrar el préstamo.' });
    }
    return { borrado: true };
  }
};
