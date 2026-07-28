import { prestamosAbiertos } from '$lib/server/ejemplares/prestamos';
import { FACETAS } from '$lib/server/explorar/facetas';
import type { PageServerLoad } from './$types';

const MUESTRA_PRESTAMOS = 5;

export const load: PageServerLoad = async () => {
  const abiertos = await prestamosAbiertos();

  // §6 del handout: «No sé qué leer» es una de las cuatro preguntas con las
  // que se abre la app, y las etiquetas son el activo más desaprovechado del
  // catálogo. Las cifras van acá para que el bloque no sea otro menú.
  const facetas = await Promise.all(
    FACETAS.map(async (f) => ({ clave: f.clave, rotulo: f.rotulo, total: await f.total() }))
  );

  return {
    prestamosAbiertos: abiertos.slice(0, MUESTRA_PRESTAMOS),
    totalPrestamos: abiertos.length,
    facetas
  };
};
