import { fail } from '@sveltejs/kit';
import {
  sitiosConConteo, crearSitio, renombrarSitio
} from '$lib/server/ejemplares/sitios';
import type { Actions, PageServerLoad } from './$types';

// Number(null) es 0 y Number.isInteger(0) es true: exigir > 0 descarta un
// campo ausente además de negativos, ya que los ids son seriales de Postgres.
function idPositivo(valor: FormDataEntryValue | null): number | null {
  const n = Number(valor);
  return Number.isInteger(n) && n > 0 ? n : null;
}

// Cualquier cuenta con sesión puede administrar los sitios de SU localizacion:
// no es una pantalla de administración. `hooks.server.ts` ya redirige a
// /entrar sin sesión, y la localización del que se leen y en el que se escriben las
// sitios sale siempre de `locals.usuario`, nunca del formulario.
export const load: PageServerLoad = async ({ locals }) => ({
  sitios: await sitiosConConteo(locals.usuario!.localizacionId)
});

export const actions: Actions = {
  crear: async ({ request, locals }) => {
    if (!locals.usuario) return fail(401, { error: 'Sesión caducada.' });
    const datos = await request.formData();

    try {
      await crearSitio(locals.usuario, String(datos.get('nombre') ?? ''));
    } catch (e) {
      return fail(400, { error: e instanceof Error ? e.message : 'No se pudo crear el sitio.' });
    }
  },

  renombrar: async ({ request, locals }) => {
    if (!locals.usuario) return fail(401, { error: 'Sesión caducada.' });
    const datos = await request.formData();
    const id = idPositivo(datos.get('id'));
    if (id === null) return fail(400, { error: 'Sitio inválida.' });

    try {
      await renombrarSitio(locals.usuario, id, String(datos.get('nombre') ?? ''));
    } catch (e) {
      return fail(400, { error: e instanceof Error ? e.message : 'No se pudo renombrar.' });
    }
  }
};
