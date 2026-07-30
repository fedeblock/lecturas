import { pantallaExplorar } from '$lib/server/explorar/pantalla';
import type { PageServerLoad } from './$types';

// Los dos niveles dibujan LA MISMA pantalla —índice y libros a la vez—, así que
// los dos load hacen la misma llamada. Lo único que cambia es si hay un valor
// elegido en el camino.
export const load: PageServerLoad = async ({ params, url }) =>
  ({ datos: await pantallaExplorar(params.faceta, params.valor, url) });
