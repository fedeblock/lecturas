import { error } from '@sveltejs/kit';
import { faceta } from '$lib/server/explorar/facetas';
import { edicionesPor, contarEdicionesPor } from '$lib/server/explorar/consultas';
import type { PageServerLoad } from './$types';

const POR_PAGINA = 50;

export const load: PageServerLoad = async ({ params, url }) => {
  const f = faceta(params.faceta);
  if (!f) error(404, 'No existe esa forma de explorar.');

  // Un valor que no existe es un 404, no una lista vacía con un título en
  // blanco: /explorar/autor/99999 tiene que decir que no lo encontramos.
  const nombre = await f.nombreDe(params.valor);
  if (nombre === null) error(404, 'No encontramos eso en el catálogo.');

  const pagina = Math.max(Number(url.searchParams.get('pagina') ?? 1) || 1, 1);
  const [libros, total] = await Promise.all([
    edicionesPor(f.campo, params.valor, {
      limite: POR_PAGINA, desplazamiento: (pagina - 1) * POR_PAGINA
    }),
    contarEdicionesPor(f.campo, params.valor)
  ]);

  return {
    clave: f.clave,
    rotuloCorto: f.rotuloCorto,
    nombre,
    libros,
    total,
    pagina,
    totalPaginas: Math.max(Math.ceil(total / POR_PAGINA), 1)
  };
};
