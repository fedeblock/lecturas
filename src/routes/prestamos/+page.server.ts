import { fail } from '@sveltejs/kit';
import { prestamosAbiertos, devolver } from '$lib/server/ejemplares/prestamos';
import type { Actions, PageServerLoad } from './$types';

// Number(null) es 0 y Number.isInteger(0) es true, así que exigir solo
// "entero" dejaría pasar un campo ausente. Los ids de esta app son seriales
// de Postgres (empiezan en 1): pedir > 0 descarta ausente, '0' y negativos.
function idPositivo(valor: FormDataEntryValue | null): number | null {
  const n = Number(valor);
  return Number.isInteger(n) && n > 0 ? n : null;
}

export const load: PageServerLoad = async () => ({
  prestamos: await prestamosAbiertos()
});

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
  }
};
