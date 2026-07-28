import { prestamosAbiertos } from '$lib/server/ejemplares/prestamos';
import type { PageServerLoad } from './$types';

const MUESTRA_PRESTAMOS = 5;

export const load: PageServerLoad = async () => {
  const abiertos = await prestamosAbiertos();
  return { prestamosAbiertos: abiertos.slice(0, MUESTRA_PRESTAMOS), totalPrestamos: abiertos.length };
};
