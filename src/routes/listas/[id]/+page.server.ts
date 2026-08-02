import { error, fail, redirect } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { lista } from '$lib/server/db/schema';
import {
  verLista, quitarDeLista, editarLista, borrarLista, etiquetasDeLista, resumenBorrado
} from '$lib/server/social/listas';
import { guardarImagenSubida, borrarImagenSubida } from '$lib/server/imagenes';
import { resumenLectorPorEdicion } from '$lib/server/lecturas/marcas';
import type { Actions, PageServerLoad } from './$types';

// Number(null) es 0 y Number.isInteger(0) es true: exigir > 0 descarta un
// campo ausente además de negativos, ya que los ids son seriales de Postgres.
function idPositivo(valor: FormDataEntryValue | null): number | null {
  const n = Number(valor);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function directorioImagenes(): string {
  const dir = process.env.LISTAS_IMAGENES_PATH;
  if (!dir) throw new Error('Falta LISTAS_IMAGENES_PATH en el entorno.');
  return dir;
}

export const load: PageServerLoad = async ({ params, locals }) => {
  const listaId = idPositivo(params.id);
  if (listaId === null) error(400, 'Lista inválida.');

  // verLista() devuelve null si la lista existe pero el usuario no puede
  // verla, pero *lanza* si el id no corresponde a ninguna lista — las dos
  // situaciones se muestran igual acá, como un 404, para no revelar cuál de
  // las dos pasó.
  let resultado;
  try {
    resultado = await verLista(locals.usuario!, listaId);
  } catch {
    error(404, 'No encontramos esa lista.');
  }
  if (!resultado) error(404, 'No encontramos esa lista.');

  // Editar y borrar son del dueño. El `load` lo decide una vez y la plantilla
  // lo usa: así la pantalla no ofrece controles que la acción va a rechazar.
  const esDuenio = resultado.lista.propietarioId === locals.usuario!.id;

  return {
    ...resultado,
    esDuenio,
    // Lo mismo que en Lecturas: qué se puede abrir en el lector, y con cuántas
    // marcas. Un objeto y no un Map, que no sobrevive la serialización.
    lector: Object.fromEntries(
      await resumenLectorPorEdicion(
        locals.usuario!.id,
        resultado.items.map((i) => i.edicionId)
      )
    ),
    etiquetas: await etiquetasDeLista(listaId),
    // El aviso de borrado necesita saber qué se destruye; si no sos el dueño
    // no hay aviso que dibujar, así que tampoco se consulta.
    borrado: esDuenio
      ? await resumenBorrado(listaId, resultado.lista.propietarioId)
      : { items: 0, deOtros: 0, nombresDeOtros: [] as string[] }
  };
};

export const actions: Actions = {
  quitar: async ({ request, locals, params }) => {
    if (!locals.usuario) return fail(401, { error: 'Sesión caducada.' });
    const listaId = idPositivo(params.id);
    const datos = await request.formData();
    const obraId = idPositivo(datos.get('obraId'));

    if (listaId === null || obraId === null) {
      return fail(400, { error: 'Lista u obra inválida.' });
    }

    try {
      await quitarDeLista(locals.usuario, listaId, obraId);
    } catch (e) {
      return fail(400, { error: e instanceof Error ? e.message : 'No se pudo quitar el libro.' });
    }
  },

  editar: async ({ request, locals, params }) => {
    if (!locals.usuario) return fail(401, { error: 'Sesión caducada.' });
    const listaId = idPositivo(params.id);
    if (listaId === null) return fail(400, { error: 'Lista inválida.' });

    const datos = await request.formData();

    try {
      await editarLista(locals.usuario, listaId, {
        nombre: String(datos.get('nombre') ?? ''),
        descripcion: String(datos.get('descripcion') ?? ''),
        visibilidad: datos.get('visibleFamilia') !== null ? 'familia' : 'privada',
        colaborativa: datos.get('colaborativa') !== null,
        // Separadas por coma: es lo que una persona escribe sin pensarlo.
        etiquetas: String(datos.get('etiquetas') ?? '')
          .split(',').map((s) => s.trim()).filter(Boolean)
      });

      // La imagen va aparte porque puede no venir: un formulario enviado sin
      // elegir fichero trae un File de 0 bytes, no un campo ausente.
      const fichero = datos.get('imagen');
      if (fichero instanceof File && fichero.size > 0) {
        const dir = directorioImagenes();
        const anterior = (await verLista(locals.usuario, listaId))?.lista.imagenRuta ?? null;
        const nombre = await guardarImagenSubida(fichero, dir);
        await db.update(lista).set({ imagenRuta: nombre }).where(eq(lista.id, listaId));
        // La anterior se borra RECIÉN cuando la nueva está guardada y apuntada:
        // si sharp rechaza el fichero, la que había sigue en su sitio.
        borrarImagenSubida(anterior, dir);
      }
    } catch (e) {
      return fail(400, { error: e instanceof Error ? e.message : 'No se pudo guardar la lista.' });
    }
  },

  borrar: async ({ locals, params }) => {
    if (!locals.usuario) return fail(401, { error: 'Sesión caducada.' });
    const listaId = idPositivo(params.id);
    if (listaId === null) return fail(400, { error: 'Lista inválida.' });

    try {
      const { imagenRuta } = await borrarLista(locals.usuario, listaId);
      borrarImagenSubida(imagenRuta, directorioImagenes());
    } catch (e) {
      return fail(400, { error: e instanceof Error ? e.message : 'No se pudo borrar la lista.' });
    }

    // Fuera del try a propósito: `redirect` funciona lanzando, y atraparlo lo
    // convertiría en un mensaje de error en vez de en una redirección.
    redirect(303, '/listas');
  }
};
