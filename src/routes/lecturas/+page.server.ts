import { misLecturas, conteoPorEstado } from '$lib/server/lecturas';
import { terminadosEsteAnio } from '$lib/server/inicio';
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

  const [libros, conteo, terminados] = await Promise.all([
    misLecturas(u.id, estado),
    conteoPorEstado(u.id),
    // El estante solo se dibuja bajo «Terminado», así que no se consulta en
    // los otros tres estados.
    estado === 'terminado' ? terminadosEsteAnio(u.id) : Promise.resolve([])
  ]);

  return { estado, libros, conteo, terminados };
};
