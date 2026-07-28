import { FACETAS } from '$lib/server/explorar/facetas';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async () => {
  // Seis consultas de conteo en paralelo: son `count(*)` sobre índices, así
  // que en serie tampoco dolerían, pero no hay razón para encadenarlas.
  const facetas = await Promise.all(
    FACETAS.map(async (f) => ({ clave: f.clave, rotulo: f.rotulo, total: await f.total() }))
  );
  return { facetas };
};
