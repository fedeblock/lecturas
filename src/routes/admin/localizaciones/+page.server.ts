import { error, fail } from '@sveltejs/kit';
import { m } from '$lib/paraglide/messages.js';
import {
  crearLocalizacion, renombrarLocalizacion, borrarLocalizacion,
  localizacionesConUso, ErrorAltaUsuario
} from '$lib/server/admin/usuarios';
import type { Actions, PageServerLoad } from './$types';

function idPositivo(valor: FormDataEntryValue | null): number | null {
  const n = Number(valor);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/**
 * Las localizaciones de la instalación.
 *
 * Existe porque faltaba un eslabón: el alta de cuentas necesita una localización y el
 * desplegable se llena de `localizacionesDisponibles()`, así que en una instalación
 * nueva —sin ninguna localización— NO se podía crear la segunda cuenta desde la
 * interfaz. La única salida era el CLI del servidor, que resuelve el caso con
 * `asegurarLocalizacion` pero pide ssh.
 *
 * El borrado SÍ existe, y solo para una localización vacía: con cuentas dejaría a
 * esas personas sin localización —`usuario.localizacion_id` es NOT NULL— y con sitios
 * habría que decidir qué pasa con los libros de dentro, que es lo que pregunta la
 * pantalla de Sitios. Por eso la pantalla muestra cuánto cuelga de cada una: la cifra
 * dice qué falta vaciar antes de que el borrado se ofrezca.
 *
 * Este comentario decía «No hay borrado» y era falso desde que se agregó el botón.
 */
export const load: PageServerLoad = async ({ locals }) => {
  if (locals.usuario?.rol !== 'admin') error(403, m.error_solo_admin());
  return { localizaciones: await localizacionesConUso() };
};

export const actions: Actions = {
  crear: async ({ request, locals }) => {
    // En un POST el `load` no corre: esta es la única guarda real.
    if (locals.usuario?.rol !== 'admin') return fail(403, { error: m.error_no_autorizado() });

    const datos = await request.formData();
    const nombre = String(datos.get('nombre') ?? '');
    try {
      const nuevo = await crearLocalizacion(nombre);
      return { creado: nuevo.nombre };
    } catch (e) {
      if (e instanceof ErrorAltaUsuario) return fail(400, { error: e.message, nombre });
      throw e;
    }
  },

  renombrar: async ({ request, locals }) => {
    if (locals.usuario?.rol !== 'admin') return fail(403, { error: m.error_no_autorizado() });

    const datos = await request.formData();
    const id = idPositivo(datos.get('id'));
    if (id === null) return fail(400, { error: m.error_localizacion_invalida() });

    try {
      await renombrarLocalizacion(id, String(datos.get('nombre') ?? ''));
    } catch (e) {
      if (e instanceof ErrorAltaUsuario) return fail(400, { error: e.message });
      throw e;
    }
    return { renombrado: id };
  },

  borrar: async ({ request, locals }) => {
    if (locals.usuario?.rol !== 'admin') return fail(403, { error: m.error_no_autorizado() });

    const datos = await request.formData();
    const id = idPositivo(datos.get('id'));
    if (id === null) return fail(400, { error: m.error_localizacion_invalida() });

    try {
      await borrarLocalizacion(id);
    } catch (e) {
      if (e instanceof ErrorAltaUsuario) return fail(400, { error: e.message });
      throw e;
    }
    return { borrado: true };
  }
};
