import { fail } from '@sveltejs/kit';
import {
  ubicacionesConConteo, crearUbicacion, renombrarUbicacion
} from '$lib/server/ejemplares/ubicaciones';
import type { Actions, PageServerLoad } from './$types';

// Number(null) es 0 y Number.isInteger(0) es true: exigir > 0 descarta un
// campo ausente además de negativos, ya que los ids son seriales de Postgres.
function idPositivo(valor: FormDataEntryValue | null): number | null {
  const n = Number(valor);
  return Number.isInteger(n) && n > 0 ? n : null;
}

// Cualquier cuenta con sesión puede administrar las ubicaciones de SU hogar:
// no es una pantalla de administración. `hooks.server.ts` ya redirige a
// /entrar sin sesión, y el hogar del que se leen y en el que se escriben las
// ubicaciones sale siempre de `locals.usuario`, nunca del formulario.
export const load: PageServerLoad = async ({ locals }) => ({
  ubicaciones: await ubicacionesConConteo(locals.usuario!.hogarId)
});

export const actions: Actions = {
  crear: async ({ request, locals }) => {
    if (!locals.usuario) return fail(401, { error: 'Sesión caducada.' });
    const datos = await request.formData();

    try {
      await crearUbicacion(locals.usuario, String(datos.get('nombre') ?? ''));
    } catch (e) {
      return fail(400, { error: e instanceof Error ? e.message : 'No se pudo crear la ubicación.' });
    }
  },

  renombrar: async ({ request, locals }) => {
    if (!locals.usuario) return fail(401, { error: 'Sesión caducada.' });
    const datos = await request.formData();
    const id = idPositivo(datos.get('id'));
    if (id === null) return fail(400, { error: 'Ubicación inválida.' });

    try {
      await renombrarUbicacion(locals.usuario, id, String(datos.get('nombre') ?? ''));
    } catch (e) {
      return fail(400, { error: e instanceof Error ? e.message : 'No se pudo renombrar.' });
    }
  }
};
