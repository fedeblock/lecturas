import { fail, redirect } from '@sveltejs/kit';
import { crearLista, listasVisibles } from '$lib/server/social/listas';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => ({
  listas: await listasVisibles(locals.usuario!.id)
});

export const actions: Actions = {
  crear: async ({ request, locals }) => {
    if (!locals.usuario) return fail(401, { error: 'Sesión caducada.' });
    const datos = await request.formData();
    const nombre = String(datos.get('nombre') ?? '');
    const descripcion = String(datos.get('descripcion') ?? '').trim() || undefined;
    const visibilidad = datos.get('visibleFamilia') === 'on' ? 'familia' : 'privada';
    const colaborativa = datos.get('colaborativa') === 'on';

    let creada;
    try {
      creada = await crearLista(locals.usuario.id, nombre, { descripcion, visibilidad, colaborativa });
    } catch (e) {
      return fail(400, { error: e instanceof Error ? e.message : 'No se pudo crear la lista.' });
    }

    // Redirige a la lista recién creada en vez de quedarse en /listas: ahí es
    // donde se ve su nombre como encabezado y su visibilidad, no en la tarjeta
    // de la lista índice.
    redirect(303, `/listas/${creada.id}`);
  }
};
