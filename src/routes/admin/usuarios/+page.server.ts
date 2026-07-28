import { error, fail } from '@sveltejs/kit';
import {
  crearUsuario, estadisticasUsuarios, cambiarActivo, hogaresDisponibles, ErrorAltaUsuario
} from '$lib/server/admin/usuarios';
import type { Actions, PageServerLoad } from './$types';

// Number(null) es 0 y Number.isInteger(0) es true: exigir > 0 descarta un
// campo ausente además de negativos, ya que los ids son seriales de Postgres.
function idPositivo(valor: FormDataEntryValue | null): number | null {
  const n = Number(valor);
  return Number.isInteger(n) && n > 0 ? n : null;
}

export const load: PageServerLoad = async ({ locals }) => {
  if (locals.usuario?.rol !== 'admin') error(403, 'Esta sección es solo para administradores.');

  const [usuarios, hogares] = await Promise.all([estadisticasUsuarios(), hogaresDisponibles()]);
  return { usuarios, hogares };
};

export const actions: Actions = {
  crear: async ({ request, locals }) => {
    // `crearUsuario` no comprueba quién la llama, y en un POST el `load` no
    // corre: esta línea es la única guarda real de esta acción. Sin ella,
    // cualquiera con sesión podría darse a sí mismo una cuenta de admin.
    if (locals.usuario?.rol !== 'admin') return fail(403, { error: 'No autorizado.' });

    const datos = await request.formData();
    const nombre = String(datos.get('nombre') ?? '');
    const email = String(datos.get('email') ?? '');
    const password = String(datos.get('password') ?? '');
    const rol = datos.get('rol') === 'admin' ? 'admin' : 'miembro';
    const hogarId = idPositivo(datos.get('hogarId'));

    if (hogarId === null) return fail(400, { error: 'Elegí un hogar.', nombre, email });

    try {
      const creado = await crearUsuario({ nombre, email, password, rol, hogarId });
      return { creado: creado.nombre };
    } catch (e) {
      // Los mensajes de ErrorAltaUsuario están escritos para leerse;
      // cualquier otro fallo es del servidor y no se le enseña a nadie.
      if (e instanceof ErrorAltaUsuario) return fail(400, { error: e.message, nombre, email });
      throw e;
    }
  },

  activar: async ({ request, locals }) => {
    if (locals.usuario?.rol !== 'admin') return fail(403, { error: 'No autorizado.' });

    const datos = await request.formData();
    const id = idPositivo(datos.get('id'));
    const activo = datos.get('activo') === 'true';
    if (id === null) return fail(400, { error: 'Usuario inválido.' });

    // Un admin que se desactiva a sí mismo pierde el acceso en la petición
    // siguiente y, si es el único, deja el sistema sin nadie que pueda
    // reactivarlo — habría que entrar por `scripts/crear-admin.ts`.
    if (id === locals.usuario.id && !activo) {
      return fail(400, { error: 'No podés desactivar tu propia cuenta.' });
    }

    await cambiarActivo(id, activo);
    return { ok: true };
  }
};
