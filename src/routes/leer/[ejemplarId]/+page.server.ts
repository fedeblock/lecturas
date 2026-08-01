import { error, fail } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { ejemplar, edicion } from '$lib/server/db/schema';
import { formatoParaLeer } from '$lib/lector/formatos';
import { posicionDe } from '$lib/server/lecturas/posicion';
import { marcasDe } from '$lib/server/lecturas/marcas';
import { marcarEstado, ultimaLectura } from '$lib/server/lecturas';
import type { Actions, PageServerLoad } from './$types';

/**
 * Leer un libro en el navegador.
 *
 * El fichero no lo sirve esta ruta: lo baja el navegador de
 * `/ebook/[ejemplarId]/[formato]`, que ya existía para la descarga y ya
 * comprueba la sesión por su cuenta. Acá solo se decide QUÉ se abre y CON QUÉ
 * posición, que es lo que hace falta antes de pintar nada.
 */
export const load: PageServerLoad = async ({ params, locals }) => {
  // `hooks.server.ts` ya redirige a los anónimos, pero esta ruta expone el
  // contenido de un libro y comprueba por su cuenta, igual que `/ebook`.
  if (!locals.usuario) error(401, 'Necesitás iniciar sesión.');

  const id = Number(params.ejemplarId);
  if (!Number.isInteger(id) || id <= 0) error(400, 'Ejemplar inválido.');

  const [fila] = await db
    .select({
      tipo: ejemplar.tipo,
      formatos: ejemplar.formatos,
      edicionId: ejemplar.edicionId,
      obraId: edicion.obraId,
      titulo: edicion.titulo,
      autores: edicion.autoresTexto
    })
    .from(ejemplar)
    .innerJoin(edicion, eq(edicion.id, ejemplar.edicionId))
    .where(eq(ejemplar.id, id))
    .limit(1);

  if (!fila || fila.tipo !== 'digital') error(404, 'Ese ejemplar no tiene fichero para leer.');

  const elegido = formatoParaLeer(fila.formatos);
  // Un ejemplar solo-PDF llega acá si alguien escribe la URL a mano: la ficha
  // no ofrece el enlace. El mensaje dice por qué, que es más útil que un 404.
  if (!elegido) error(404, 'El lector abre EPUB, MOBI y FB2, y este libro no tiene ninguno.');

  const formato = elegido.formato.toUpperCase();
  const [posicion, lectura, marcas] = await Promise.all([
    posicionDe(locals.usuario.id, fila.edicionId, formato),
    ultimaLectura(locals.usuario.id, fila.edicionId),
    marcasDe(locals.usuario.id, fila.edicionId, formato)
  ]);

  return {
    ejemplarId: id,
    edicionId: fila.edicionId,
    // Para el «Volver»: se vuelve a la ficha de la OBRA, que es la pantalla de
    // donde se vino; `/obra/[id]` espera el id de la obra, no el de la edición.
    obraId: fila.obraId,
    titulo: fila.titulo,
    autores: fila.autores,
    formato,
    // La URL de descarga la arma la plantilla, y `/ebook` espera el formato en
    // minúsculas: se manda ya normalizado para no repetir el criterio allá.
    formatoUrl: elegido.formato.toLowerCase(),
    bytes: elegido.bytes,
    posicion,
    // Todas de una vez y no por sección: son pocas por libro, y el riel las
    // necesita completas para listarlas ordenadas por posición.
    marcas,
    // Para decidir si ofrecer «Marcar como leyendo». Abrir el lector no cambia
    // ningún estado: empezar a leer sigue siendo un acto deliberado.
    yaLeyendo: lectura?.estado === 'leyendo' && lectura.fin === null
  };
};

export const actions: Actions = {
  /**
   * «Marcar como leyendo», desde el propio lector.
   *
   * Llama al mismo `marcarEstado` que la ficha: no hay un segundo camino para
   * empezar una lectura, y por eso tampoco hay que repetir acá la lógica de
   * relecturas que ese módulo ya resolvió.
   */
  leyendo: async ({ params, locals }) => {
    if (!locals.usuario) return fail(401, { error: 'Necesitás iniciar sesión.' });

    const id = Number(params.ejemplarId);
    if (!Number.isInteger(id) || id <= 0) return fail(400, { error: 'Ejemplar inválido.' });

    const [fila] = await db.select({ edicionId: ejemplar.edicionId })
      .from(ejemplar).where(eq(ejemplar.id, id)).limit(1);
    if (!fila) return fail(404, { error: 'Ese ejemplar no existe.' });

    await marcarEstado(locals.usuario.id, fila.edicionId, 'leyendo');
  }
};
