import { misLecturas, conteoPorEstado } from '$lib/server/lecturas';
import type { EstadoLectura } from '$lib/server/db/schema';
import type { PageServerLoad } from './$types';

const ESTADOS: EstadoLectura[] = ['leyendo', 'pendiente', 'terminado', 'abandonado'];

export const load: PageServerLoad = async ({ url, locals }) => {
  const u = locals.usuario!;

  // Un estado que no existe cae en «leyendo» en vez de dar 404: el query
  // string es parte de la interfaz, no del catálogo, y equivocarlo no es un
  // recurso que falte.
  const pedido = url.searchParams.get('estado');
  const estado = ESTADOS.includes(pedido as EstadoLectura)
    ? (pedido as EstadoLectura)
    : 'leyendo';

  const [libros, conteo] = await Promise.all([
    misLecturas(u.id, estado),
    conteoPorEstado(u.id)
  ]);

  return { estado, libros, conteo };
};
