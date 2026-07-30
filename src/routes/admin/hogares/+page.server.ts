import { error, fail } from '@sveltejs/kit';
import {
  crearHogar, renombrarHogar, hogaresConUso, ErrorAltaUsuario
} from '$lib/server/admin/usuarios';
import type { Actions, PageServerLoad } from './$types';

function idPositivo(valor: FormDataEntryValue | null): number | null {
  const n = Number(valor);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/**
 * Los hogares de la instalación.
 *
 * Existe porque faltaba un eslabón: el alta de cuentas necesita un hogar y el
 * desplegable se llena de `hogaresDisponibles()`, así que en una instalación
 * nueva —sin ningún hogar— NO se podía crear la segunda cuenta desde la
 * interfaz. La única salida era el CLI del servidor, que resuelve el caso con
 * `asegurarHogar` pero pide ssh.
 *
 * No hay borrado: un hogar sin cuentas ni ubicaciones no molesta, y uno con
 * cuentas dejaría a esas personas sin hogar —`usuario.hogar_id` es NOT NULL—.
 * Por eso la pantalla muestra cuánto cuelga de cada uno en vez de ofrecer
 * borrarlos.
 */
export const load: PageServerLoad = async ({ locals }) => {
  if (locals.usuario?.rol !== 'admin') error(403, 'Esta sección es solo para administradores.');
  return { hogares: await hogaresConUso() };
};

export const actions: Actions = {
  crear: async ({ request, locals }) => {
    // En un POST el `load` no corre: esta es la única guarda real.
    if (locals.usuario?.rol !== 'admin') return fail(403, { error: 'No autorizado.' });

    const datos = await request.formData();
    const nombre = String(datos.get('nombre') ?? '');
    try {
      const nuevo = await crearHogar(nombre);
      return { creado: nuevo.nombre };
    } catch (e) {
      if (e instanceof ErrorAltaUsuario) return fail(400, { error: e.message, nombre });
      throw e;
    }
  },

  renombrar: async ({ request, locals }) => {
    if (locals.usuario?.rol !== 'admin') return fail(403, { error: 'No autorizado.' });

    const datos = await request.formData();
    const id = idPositivo(datos.get('id'));
    if (id === null) return fail(400, { error: 'Hogar inválido.' });

    try {
      await renombrarHogar(id, String(datos.get('nombre') ?? ''));
    } catch (e) {
      if (e instanceof ErrorAltaUsuario) return fail(400, { error: e.message });
      throw e;
    }
    return { renombrado: id };
  }
};
