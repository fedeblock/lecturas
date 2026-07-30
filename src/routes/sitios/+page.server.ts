import { error, fail } from '@sveltejs/kit';
import {
  sitiosConConteo, sitiosAgrupados, crearSitio, renombrarSitio, borrarSitio
} from '$lib/server/ejemplares/sitios';
import { localizacionesConUso } from '$lib/server/admin/usuarios';
import type { Actions, PageServerLoad } from './$types';

function idPositivo(valor: FormDataEntryValue | null): number | null {
  const n = Number(valor);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/**
 * Un sitio está DENTRO de una localización, y la pantalla lo muestra así: un grupo
 * por localización, con sus sitios debajo.
 *
 * Un miembro ve la suya, que es la única donde puede trabajar. Un admin ve todas:
 * es quien administra la instalación, y con dos casas compartiendo el catálogo la
 * alternativa era entrar y salir de cuentas para ordenar los estantes de cada una.
 */
export const load: PageServerLoad = async ({ locals }) => {
  const u = locals.usuario;
  if (!u) error(401, 'Necesitás iniciar sesión.');

  const todas = await localizacionesConUso();
  const visibles = u.rol === 'admin' ? todas : todas.filter((l) => l.id === u.localizacionId);

  return {
    esAdmin: u.rol === 'admin',
    localizaciones: await Promise.all(
      visibles.map(async (l) => ({ ...l, sitios: await sitiosConConteo(l.id) }))
    ),
    // Los destinos posibles al vaciar un estante: TODOS los sitios, no solo los de
    // `localizaciones`. Son dos listas distintas a propósito — `localizaciones` es
    // lo que esta cuenta puede ADMINISTRAR (un miembro, solo la suya), y `destinos`
    // es a dónde pueden IR los libros, que es cualquier parte, igual que en «Mover».
    destinos: await sitiosAgrupados()
  };
};

export const actions: Actions = {
  crear: async ({ request, locals }) => {
    if (!locals.usuario) return fail(401, { error: 'Sesión caducada.' });
    const datos = await request.formData();
    const nombre = String(datos.get('nombre') ?? '');
    // Sin `localizacionId` se crea en la propia: es el caso de un miembro, cuya
    // pantalla no ofrece elegir.
    const localizacionId = idPositivo(datos.get('localizacionId')) ?? undefined;

    try {
      await crearSitio(locals.usuario, nombre, localizacionId);
    } catch (e) {
      return fail(400, { error: e instanceof Error ? e.message : 'No se pudo crear el sitio.', nombre });
    }
    return { creado: nombre.trim() };
  },

  renombrar: async ({ request, locals }) => {
    if (!locals.usuario) return fail(401, { error: 'Sesión caducada.' });
    const datos = await request.formData();
    const id = idPositivo(datos.get('id'));
    if (id === null) return fail(400, { error: 'Sitio inválido.' });

    try {
      await renombrarSitio(locals.usuario, id, String(datos.get('nombre') ?? ''));
    } catch (e) {
      return fail(400, { error: e instanceof Error ? e.message : 'No se pudo renombrar el sitio.' });
    }
    return { renombrado: id };
  },

  borrar: async ({ request, locals }) => {
    if (!locals.usuario) return fail(401, { error: 'Sesión caducada.' });
    const datos = await request.formData();
    const id = idPositivo(datos.get('id'));
    if (id === null) return fail(400, { error: 'Sitio inválido.' });

    // El destino de los libros que estaban dentro viene en UN campo: el
    // desplegable manda o el id de otro sitio, o el literal `sin-sitio`. Un solo
    // campo y no dos porque son opciones excluyentes de la misma pregunta — la
    // primera versión leía el id de un `moverA` aparte que siempre iba vacío, así
    // que el servicio recibía «sin destino» y se negaba con razón.
    //
    // `sin-sitio` es explícito y no el valor por omisión: dejar cuarenta libros sin
    // estante tiene que ser algo que alguien eligió.
    const aDonde = String(datos.get('aDonde') ?? '');
    const destino = aDonde === 'sin-sitio'
      ? { dejarSinSitio: true }
      : { moverA: idPositivo(aDonde) ?? undefined };

    try {
      const { movidos, aSitio } = await borrarSitio(locals.usuario, id, destino);
      return { borrado: { movidos, aSitio } };
    } catch (e) {
      return fail(400, { error: e instanceof Error ? e.message : 'No se pudo borrar el sitio.' });
    }
  }
};
