import { error, fail } from '@sveltejs/kit';
import { verLista, quitarDeLista } from '$lib/server/social/listas';
import type { Actions, PageServerLoad } from './$types';

// Number(null) es 0 y Number.isInteger(0) es true: exigir > 0 descarta un
// campo ausente además de negativos, ya que los ids son seriales de Postgres.
function idPositivo(valor: FormDataEntryValue | null): number | null {
  const n = Number(valor);
  return Number.isInteger(n) && n > 0 ? n : null;
}

export const load: PageServerLoad = async ({ params, locals }) => {
  const listaId = idPositivo(params.id);
  if (listaId === null) error(400, 'Lista inválida.');

  // verLista() devuelve null si la lista existe pero el usuario no puede
  // verla, pero *lanza* si el id no corresponde a ninguna lista — las dos
  // situaciones se muestran igual acá, como un 404, para no revelar cuál de
  // las dos pasó.
  let resultado;
  try {
    resultado = await verLista(locals.usuario!, listaId);
  } catch {
    error(404, 'No encontramos esa lista.');
  }
  if (!resultado) error(404, 'No encontramos esa lista.');

  return resultado;
};

export const actions: Actions = {
  quitar: async ({ request, locals, params }) => {
    if (!locals.usuario) return fail(401, { error: 'Sesión caducada.' });
    const listaId = idPositivo(params.id);
    const datos = await request.formData();
    const obraId = idPositivo(datos.get('obraId'));

    if (listaId === null || obraId === null) {
      return fail(400, { error: 'Lista u obra inválida.' });
    }

    try {
      await quitarDeLista(locals.usuario, listaId, obraId);
    } catch (e) {
      return fail(400, { error: e instanceof Error ? e.message : 'No se pudo quitar el libro.' });
    }
  }
};
