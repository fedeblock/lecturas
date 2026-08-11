import { error, fail } from '@sveltejs/kit';
import { m } from '$lib/paraglide/messages.js';
import { eq } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { ejemplar, edicion } from '$lib/server/db/schema';
import { formatoParaLeer } from '$lib/lector/formatos';
import { posicionDe } from '$lib/server/lecturas/posicion';
import { marcasDe } from '$lib/server/lecturas/marcas';
import { marcarEstado, releer, ultimaLectura } from '$lib/server/lecturas';
import type { Actions, PageServerLoad } from './$types';

/**
 * Leer un libro en el navegador.
 *
 * El fichero no lo sirve esta ruta: lo baja el navegador de
 * `/ebook/[ejemplarId]/[formato]`, que ya existía para la descarga y ya
 * comprueba la sesión por su cuenta. Acá solo se decide QUÉ se abre y CON QUÉ
 * posición, que es lo que hace falta antes de pintar nada.
 */
export const load: PageServerLoad = async ({ params, locals, url }) => {
  // `hooks.server.ts` ya redirige a los anónimos, pero esta ruta expone el
  // contenido de un libro y comprueba por su cuenta, igual que `/ebook`.
  if (!locals.usuario) error(401, m.error_necesitas_sesion());

  const id = Number(params.ejemplarId);
  if (!Number.isInteger(id) || id <= 0) error(400, m.error_ejemplar_invalido());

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

  if (!fila || fila.tipo !== 'digital') error(404, m.ruta_ejemplar_sin_fichero());

  const elegido = formatoParaLeer(fila.formatos);
  // Un ejemplar solo-PDF llega acá si alguien escribe la URL a mano: la ficha
  // no ofrece el enlace. El mensaje dice por qué, que es más útil que un 404.
  if (!elegido) error(404, m.ruta_formato_no_legible());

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
    // El estado, y no un booleano «ya leyendo»: el botón tiene tres caras y una
    // de ellas es «Releer». Sobre un libro terminado, empezar a leerlo otra vez
    // es una vuelta nueva y tiene que decirlo — con el booleano, este botón
    // llamaba a `marcarEstado` a ciegas y era la tercera puerta al duplicado.
    // Abrir el lector sigue sin cambiar ningún estado: leer es deliberado.
    estadoLectura: lectura?.estado ?? null,
    // `?ver=marcas` lo pone el marcador de una tarjeta. Que sea un parámetro y
    // no una ruta aparte es a propósito: es el mismo lector, abierto de otra
    // manera, y así compartir el enlace conserva la intención.
    verMarcas: url.searchParams.get('ver') === 'marcas'
  };
};

/**
 * La edición de un ejemplar, o el `fail` que corresponda. Lo comparten las dos
 * acciones, que solo se diferencian en qué le piden después al módulo de
 * lecturas.
 */
async function edicionDe(ejemplarId: string, usuarioId: number | undefined) {
  if (!usuarioId) return { error: fail(401, { error: m.error_necesitas_sesion() }) };

  const id = Number(ejemplarId);
  if (!Number.isInteger(id) || id <= 0) return { error: fail(400, { error: m.error_ejemplar_invalido() }) };

  const [fila] = await db.select({ edicionId: ejemplar.edicionId })
    .from(ejemplar).where(eq(ejemplar.id, id)).limit(1);
  if (!fila) return { error: fail(404, { error: m.dom_ejemplar_no_existe_2() }) };

  return { edicionId: fila.edicionId, usuarioId };
}

export const actions: Actions = {
  /**
   * «Marcar como leyendo», desde el propio lector.
   *
   * Llama al mismo `marcarEstado` que la ficha: no hay un segundo camino para
   * empezar una lectura, y por eso tampoco hay que repetir acá su lógica.
   */
  leyendo: async ({ params, locals }) => {
    const r = await edicionDe(params.ejemplarId, locals.usuario?.id);
    if (r.error) return r.error;

    // Con `lectura_abierta_uq` en la base, esto ya puede fallar: dos envíos a la
    // vez sobre un libro sin estado insertan los dos. Una acción que lanza es
    // una pantalla de error, no un aviso en el formulario.
    try {
      await marcarEstado(r.usuarioId, r.edicionId, 'leyendo');
    } catch (err) {
      return fail(400, { error: err instanceof Error ? err.message : m.ruta_error_marcar() });
    }
  },

  /**
   * «Releer», desde el lector: la vuelta nueva sobre un libro ya terminado.
   *
   * Separada de `leyendo` a propósito, igual que en la ficha. Bifurcar una
   * lectura es un acto explícito y el botón lo dice; cuando las dos cosas
   * entraban por la misma puerta, abrir un libro terminado duplicaba la lectura
   * sin que nadie lo pidiera.
   */
  releer: async ({ params, locals }) => {
    const r = await edicionDe(params.ejemplarId, locals.usuario?.id);
    if (r.error) return r.error;

    try {
      await releer(r.usuarioId, r.edicionId);
    } catch (err) {
      return fail(400, { error: err instanceof Error ? err.message : m.obra_error_releer() });
    }
  }
};
