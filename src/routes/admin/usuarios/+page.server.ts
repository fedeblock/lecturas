import { error, fail } from '@sveltejs/kit';
import { m } from '$lib/paraglide/messages.js';
import {
  crearUsuario, estadisticasUsuarios, cambiarActivo, cambiarRol, cambiarLocalizacion,
  restablecerPassword, editarCuenta, localizacionesDisponibles, ErrorAltaUsuario
} from '$lib/server/admin/usuarios';
import type { Actions, PageServerLoad } from './$types';

// Number(null) es 0 y Number.isInteger(0) es true: exigir > 0 descarta un
// campo ausente además de negativos, ya que los ids son seriales de Postgres.
function idPositivo(valor: FormDataEntryValue | null): number | null {
  const n = Number(valor);
  return Number.isInteger(n) && n > 0 ? n : null;
}

export const load: PageServerLoad = async ({ locals }) => {
  if (locals.usuario?.rol !== 'admin') error(403, m.error_solo_admin());

  const [usuarios, localizaciones] = await Promise.all([estadisticasUsuarios(), localizacionesDisponibles()]);
  return { usuarios, localizaciones, yo: locals.usuario.id };
};

/**
 * TODAS las acciones repiten la guarda de admin, y no es copia y pega
 * innecesaria: en un POST el `load` no corre, así que la comprobación de la
 * carga no protege nada. Los servicios de `admin/usuarios.ts` tampoco comprueban
 * quién los llama —lo dice su docblock—, así que esta línea es la única guarda
 * real de cada una.
 *
 * Lo que NO se repite es la invariante del último admin: vive en el servicio,
 * porque tres operaciones distintas llegan al mismo estado roto y acá se
 * implementaría una y se olvidarían las otras dos.
 */
export const actions: Actions = {
  crear: async ({ request, locals }) => {
    if (locals.usuario?.rol !== 'admin') return fail(403, { error: m.error_no_autorizado() });

    const datos = await request.formData();
    const nombre = String(datos.get('nombre') ?? '');
    const email = String(datos.get('email') ?? '');
    const password = String(datos.get('password') ?? '');
    const rol = datos.get('rol') === 'admin' ? 'admin' : 'miembro';
    const localizacionId = idPositivo(datos.get('localizacionId'));

    if (localizacionId === null) return fail(400, { error: m.ruta_elegi_localizacion(), nombre, email });

    try {
      const creado = await crearUsuario({ nombre, email, password, rol, localizacionId });
      return { creado: creado.nombre };
    } catch (e) {
      // Los mensajes de ErrorAltaUsuario están escritos para leerse; cualquier
      // otro fallo es del servidor y no se le enseña a nadie.
      if (e instanceof ErrorAltaUsuario) return fail(400, { error: e.message, nombre, email });
      throw e;
    }
  },

  activar: async ({ request, locals }) => {
    if (locals.usuario?.rol !== 'admin') return fail(403, { error: m.error_no_autorizado() });

    const datos = await request.formData();
    const id = idPositivo(datos.get('id'));
    const activo = datos.get('activo') === 'true';
    if (id === null) return fail(400, { error: m.error_usuario_invalido() });

    // Desactivarse a sí mismo se rechaza acá aunque queden otros admins: es un
    // disparo al pie inmediato —se pierde el acceso en la petición siguiente— y
    // no hay ningún motivo para quererlo. La invariante del último admin, que es
    // otra cosa, la comprueba `cambiarActivo`.
    if (id === locals.usuario.id && !activo) {
      return fail(400, { error: m.ruta_no_desactivarte() });
    }

    try {
      await cambiarActivo(id, activo);
    } catch (e) {
      if (e instanceof ErrorAltaUsuario) return fail(400, { error: e.message });
      throw e;
    }
    return { ok: true };
  },

  rol: async ({ request, locals }) => {
    if (locals.usuario?.rol !== 'admin') return fail(403, { error: m.error_no_autorizado() });

    const datos = await request.formData();
    const id = idPositivo(datos.get('id'));
    if (id === null) return fail(400, { error: m.error_usuario_invalido() });
    const rol = datos.get('rol') === 'admin' ? 'admin' : 'miembro';

    try {
      await cambiarRol(id, rol);
    } catch (e) {
      if (e instanceof ErrorAltaUsuario) return fail(400, { error: e.message });
      throw e;
    }
    return { ok: true };
  },

  localizacion: async ({ request, locals }) => {
    if (locals.usuario?.rol !== 'admin') return fail(403, { error: m.error_no_autorizado() });

    const datos = await request.formData();
    const id = idPositivo(datos.get('id'));
    const localizacionId = idPositivo(datos.get('localizacionId'));
    if (id === null || localizacionId === null) return fail(400, { error: m.error_datos_invalidos() });

    try {
      await cambiarLocalizacion(id, localizacionId);
    } catch (e) {
      if (e instanceof ErrorAltaUsuario) return fail(400, { error: e.message });
      throw e;
    }
    return { ok: true };
  },

  editar: async ({ request, locals }) => {
    if (locals.usuario?.rol !== 'admin') return fail(403, { error: m.error_no_autorizado() });

    const datos = await request.formData();
    const id = idPositivo(datos.get('id'));
    if (id === null) return fail(400, { error: m.error_usuario_invalido() });

    try {
      await editarCuenta(id, {
        nombre: String(datos.get('nombre') ?? ''),
        email: String(datos.get('email') ?? '')
      });
    } catch (e) {
      if (e instanceof ErrorAltaUsuario) return fail(400, { error: e.message });
      throw e;
    }
    return { editado: id };
  },

  password: async ({ request, locals }) => {
    if (locals.usuario?.rol !== 'admin') return fail(403, { error: m.error_no_autorizado() });

    const datos = await request.formData();
    const id = idPositivo(datos.get('id'));
    if (id === null) return fail(400, { error: m.error_usuario_invalido() });

    try {
      await restablecerPassword(id, String(datos.get('password') ?? ''));
    } catch (e) {
      if (e instanceof ErrorAltaUsuario) return fail(400, { error: e.message });
      throw e;
    }
    // No se devuelve la contraseña: se la acaba de escribir quien la puso, y
    // repetirla en la respuesta la deja en el HTML y en el historial del
    // navegador de un equipo que puede no ser el suyo.
    return { passwordPuesta: id };
  }
};
