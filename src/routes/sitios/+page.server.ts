import { error, fail } from '@sveltejs/kit';
import { m } from '$lib/paraglide/messages.js';
import {
  sitiosConConteo, sitiosAgrupados, crearSitio, renombrarSitio, borrarSitio
} from '$lib/server/ejemplares/sitios';
import { localizacionesConUso, crearLocalizacion } from '$lib/server/admin/usuarios';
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
  if (!u) error(401, m.error_necesitas_sesion());

  // TODAS, para cualquier cuenta. Antes un miembro solo veía la suya, y eso dejaba a
  // una cuenta nueva sin forma de ver —ni de crear— el estante donde poner sus libros.
  // La localización no es un límite de seguridad en esta aplicación y un ejemplar se
  // mueve a cualquier lugar, así que esconderlas no protegía nada: estorbaba.
  const visibles = await localizacionesConUso();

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
    if (!locals.usuario) return fail(401, { error: m.error_sesion_caducada() });
    const datos = await request.formData();
    const nombre = String(datos.get('nombre') ?? '');
    // Sin `localizacionId` se crea en la propia: es el caso de un miembro, cuya
    // pantalla no ofrece elegir.
    const localizacionId = idPositivo(datos.get('localizacionId')) ?? undefined;

    try {
      await crearSitio(locals.usuario, nombre, localizacionId);
    } catch (e) {
      return fail(400, { error: e instanceof Error ? e.message : m.ruta_error_crear_sitio(), nombre });
    }
    return { creado: nombre.trim() };
  },

  renombrar: async ({ request, locals }) => {
    if (!locals.usuario) return fail(401, { error: m.error_sesion_caducada() });
    const datos = await request.formData();
    const id = idPositivo(datos.get('id'));
    if (id === null) return fail(400, { error: m.error_sitio_invalido() });

    try {
      await renombrarSitio(locals.usuario, id, String(datos.get('nombre') ?? ''));
    } catch (e) {
      return fail(400, { error: e instanceof Error ? e.message : m.ruta_error_renombrar_sitio() });
    }
    return { renombrado: id };
  },

  borrar: async ({ request, locals }) => {
    if (!locals.usuario) return fail(401, { error: m.error_sesion_caducada() });
    const datos = await request.formData();
    const id = idPositivo(datos.get('id'));
    if (id === null) return fail(400, { error: m.error_sitio_invalido() });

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
      return fail(400, { error: e instanceof Error ? e.message : m.ruta_error_borrar_sitio() });
    }
  },
  /**
   * Crear una localización, desde acá y sin ser admin.
   *
   * Vive en esta pantalla y no solo en `/admin/localizaciones` porque es donde hace
   * falta: quien está ordenando sus libros descubre que necesita «Oficina» justo
   * cuando va a crear el primer estante que va ahí. Mandarlo a la administración
   * —que un miembro no puede abrir— era pedirle un admin para decir «tengo libros en
   * otra casa».
   *
   * `crearLocalizacion` nunca comprobó el rol por dentro: la guarda estaba en la ruta
   * de administración. Así que esto no relaja ninguna comprobación, usa la misma
   * función desde otra puerta.
   *
   * BORRAR una localización sigue siendo solo de admin, en su pantalla: es destructivo
   * y afecta a las cuentas que la tienen asignada.
   */
  crearLocalizacion: async ({ request, locals }) => {
    if (!locals.usuario) return fail(401, { error: m.error_sesion_caducada() });
    const nombre = String((await request.formData()).get('nombre') ?? '');
    try {
      const creada = await crearLocalizacion(nombre);
      return { localizacionCreada: creada.nombre };
    } catch (e) {
      return fail(400, {
        error: e instanceof Error ? e.message : m.ruta_error_crear_localizacion()
      });
    }
  }
};
