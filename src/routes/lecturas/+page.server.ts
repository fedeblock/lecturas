import { misLecturas, conteoPorEstado } from '$lib/server/lecturas';
import { resumenLectorPorEdicion } from '$lib/server/lecturas/marcas';
import { terminadosEsteAnio } from '$lib/server/inicio';
import { conPromedio } from '$lib/server/social/resenas';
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

  // Qué se puede leer en el navegador de lo que hay en pantalla, y cuántas
  // marcas tiene cada uno. Una consulta para toda la lista, después de saber
  // qué libros son: es el mismo criterio que usa la ficha para sus ejemplares.
  const lector = await resumenLectorPorEdicion(u.id, libros.map((l) => l.edicionId));

  return {
    estado,
    // El promedio de la casa, en una consulta para la lista entera. Va después
    // del `Promise.all` porque depende de qué libros quedaron en pantalla.
    libros: await conPromedio(libros),
    conteo,
    terminados,
    // Un objeto y no un Map: lo que devuelve `load` viaja serializado al
    // navegador, y un Map no sobrevive el viaje.
    lector: Object.fromEntries(lector)
  };
};
