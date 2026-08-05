import { error, redirect } from '@sveltejs/kit';
import { verPerfilPublico } from '$lib/server/perfil';
import { actividad } from '$lib/server/actividad';
import type { PageServerLoad } from './$types';

/** Cuántos hechos por página. El inicio muestra 5; acá se viene a leer. */
const POR_PAGINA = 30;

// Number(null) es 0 y Number.isInteger(0) es true: exigir > 0 descarta un
// parámetro ausente además de negativos, ya que los ids son seriales de
// Postgres. Es la misma guarda que usan `/obra/[id]` y `/listas/[id]`.
function idPositivo(valor: string | undefined): number | null {
  const n = Number(valor);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/**
 * La cuenta de alguien, vista desde afuera.
 *
 * `/perfil` sigue siendo «mi cuenta» con sus formularios; esto es otra cosa y por
 * eso es otra ruta. Usa `verPerfilPublico` y NO `verPerfil`, que devuelve el
 * email y el rol — ver el comentario de aquella función.
 *
 * «Cargar más» es un enlace a `?cursor=…` y no un `fetch`: el resto del producto
 * son formularios y enlaces, y así la página funciona con JS apagado. Cada página
 * REEMPLAZA a la anterior en vez de acumular, que es lo que un enlace hace, y
 * ahorra tener que mantener una lista en memoria del cliente.
 */
export const load: PageServerLoad = async ({ params, url, locals }) => {
  // `hooks.server.ts` ya echa a los anónimos; esto es para el tipo, y para que la
  // ruta no dependa de una guarda que vive en otro fichero. Mismo criterio que
  // `/perfil`.
  if (!locals.usuario) redirect(303, '/entrar');

  const id = idPositivo(params.id);
  if (id === null) error(400, 'Cuenta inválida.');

  const perfil = await verPerfilPublico(id);
  if (!perfil) error(404, 'No existe esa cuenta.');

  // El cursor viene de la URL, así que es entrada del cliente. `actividad` lo
  // valida y sirve la primera página si no cuadra: un enlace pegado a medias no
  // debe dar un 500.
  const { eventos, cursor } = await actividad({
    usuarioId: id, limite: POR_PAGINA, cursor: url.searchParams.get('cursor')
  });

  return { perfil, eventos, cursor };
};
