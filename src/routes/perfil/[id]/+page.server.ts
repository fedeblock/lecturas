import { error, redirect } from '@sveltejs/kit';
import { m } from '$lib/paraglide/messages.js';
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
  if (id === null) error(400, m.error_cuenta_invalida());

  /*
    Las dos a la vez y no una detrás de la otra: `actividad` solo necesita el id
    de la URL, no la fila del perfil. En serie, el tiempo hasta el primer byte
    era la SUMA de los dos viajes en vez del máximo, con el UNION de trece ramas
    encolado detrás de una búsqueda de una sola fila. Es la convención que el
    inicio ya usa (`src/routes/+page.server.ts`).

    Lo único que cuesta es una consulta de muro desperdiciada cuando la cuenta no
    existe, que es el camino raro.

    El cursor viene de la URL, así que es entrada del cliente. `actividad` lo
    valida y sirve la primera página si no cuadra: un enlace pegado a medias no
    debe dar un 500.
  */
  const [perfil, muro] = await Promise.all([
    verPerfilPublico(id),
    actividad({ usuarioId: id, limite: POR_PAGINA, cursor: url.searchParams.get('cursor') })
  ]);

  if (!perfil) error(404, m.ruta_no_existe_cuenta());
  const { eventos, cursor } = muro;

  return { perfil, eventos, cursor };
};
