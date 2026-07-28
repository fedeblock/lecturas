import { buscarTexto } from '$lib/server/busqueda/texto';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url }) => {
  const q = url.searchParams.get('q') ?? '';
  // buscarTexto acota limite/desplazamiento internamente, así que pasar el
  // query-string tal cual (incluso si no es un número) es seguro.
  return { q, resultados: q ? await buscarTexto(q, { limite: 50 }) : [] };
};
