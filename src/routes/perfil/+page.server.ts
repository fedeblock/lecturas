import { fail, redirect } from '@sveltejs/kit';
import { m } from '$lib/paraglide/messages.js';
import {
  verPerfil, actualizarPerfil, cambiarPasswordPropia, ponerAvatar,
  ErrorPerfil, MAXIMO_BIO
} from '$lib/server/perfil';
import {
  guardarImagenSubida, borrarImagenSubida, ANCHO_AVATAR, BYTES_MAXIMOS
} from '$lib/server/imagenes';
import { directorioAvatares } from '$lib/server/avatares';
import { MINIMO_PASSWORD } from '$lib/server/admin/usuarios';
import { crearCredencial, listarCredenciales, revocarCredencial, ErrorCredencialOpds } from '$lib/server/opds/credenciales';
import { origenOpds, urlOpds } from '$lib/server/opds/urls';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
  // `hooks.server.ts` ya echa a los anónimos; esto es para el tipo, y para que
  // la ruta no dependa de una guarda que vive en otro fichero.
  if (!locals.usuario) redirect(303, '/entrar');

  const perfil = await verPerfil(locals.usuario.id);
  if (!perfil) redirect(303, '/entrar');

  return { perfil, credencialesOpds: await listarCredenciales(locals.usuario.id), urlOpds: urlOpds(origenOpds(url), '/opds'), maximoBio: MAXIMO_BIO, minimoPassword: MINIMO_PASSWORD, bytesMaximos: BYTES_MAXIMOS };
};

/**
 * Todas las acciones operan sobre `locals.usuario.id` y NUNCA sobre un id que
 * venga del formulario. Es lo que hace que esta pantalla no pueda usarse para
 * tocar la cuenta de otro, ni siquiera con un POST a mano.
 */
function errorOpds(e: ErrorCredencialOpds): string {
  if (e.codigo === 'nombre') return m.opds_error_nombre();
  if (e.codigo === 'limite') return m.opds_error_limite();
  return m.opds_error_clave();
}

export const actions: Actions = {
  crearClaveOpds: async ({ request, locals, setHeaders }) => {
    setHeaders({ 'cache-control': 'private, no-store' });
    if (!locals.usuario) return fail(401, { errorOpds: m.error_sesion_caducada() });
    const datos = await request.formData();
    try {
      const { clave } = await crearCredencial(locals.usuario.id, String(datos.get('nombre') ?? ''));
      return { claveOpds: clave };
    } catch (e) {
      if (e instanceof ErrorCredencialOpds) return fail(400, { errorOpds: errorOpds(e) });
      throw e;
    }
  },
  revocarClaveOpds: async ({ request, locals }) => {
    if (!locals.usuario) return fail(401, { errorOpds: m.error_sesion_caducada() });
    const datos = await request.formData(), texto = String(datos.get('id') ?? '');
    if (!/^[1-9][0-9]*$/.test(texto) || !Number.isSafeInteger(Number(texto)) || Number(texto) > 2147483647) return fail(400, { errorOpds: m.opds_error_clave() });
    try { await revocarCredencial(locals.usuario.id, Number(texto)); }
    catch (e) {
      if (e instanceof ErrorCredencialOpds) return fail(400, { errorOpds: errorOpds(e) });
      throw e;
    }
    return { hechoOpds: m.opds_revocada() };
  },
  datos: async ({ request, locals }) => {
    if (!locals.usuario) return fail(401, { error: m.error_sesion_caducada() });
    const datos = await request.formData();
    try {
      await actualizarPerfil(locals.usuario.id, {
        nombre: String(datos.get('nombre') ?? ''),
        bio: String(datos.get('bio') ?? '')
      });
    } catch (e) {
      if (e instanceof ErrorPerfil) return fail(400, { error: e.message });
      throw e;
    }
    return { hecho: m.ruta_datos_guardados() };
  },

  password: async ({ request, locals }) => {
    if (!locals.usuario) return fail(401, { error: m.error_sesion_caducada() });
    const datos = await request.formData();
    try {
      await cambiarPasswordPropia(
        locals.usuario.id,
        String(datos.get('actual') ?? ''),
        String(datos.get('nueva') ?? '')
      );
    } catch (e) {
      if (e instanceof ErrorPerfil) return fail(400, { errorPassword: e.message });
      throw e;
    }
    return { hechoPassword: m.ruta_password_cambiada() };
  },

  avatar: async ({ request, locals }) => {
    if (!locals.usuario) return fail(401, { error: m.error_sesion_caducada() });
    const datos = await request.formData();
    const fichero = datos.get('avatar');

    if (!(fichero instanceof File) || fichero.size === 0) {
      return fail(400, { errorAvatar: m.ruta_elegi_imagen() });
    }

    const dir = directorioAvatares();
    let nombre: string;
    try {
      // Cuadrada y a 256px: se dibuja como máximo a 96, y guardar 1200px sería
      // multiplicar por veinte el peso de un volumen que hay que respaldar.
      nombre = await guardarImagenSubida(fichero, dir, {
        ancho: ANCHO_AVATAR, cuadrada: true
      });
    } catch (e) {
      // `guardarImagenSubida` ya devuelve mensajes legibles («Eso no parece una
      // imagen», «pesa más de 5 MB») porque los escribió para esto.
      return fail(400, { errorAvatar: e instanceof Error ? e.message : m.error_no_pudimos_guardar() });
    }

    // El orden importa: el fichero nuevo ya está escrito, ahora se apunta la
    // base y solo entonces se borra el viejo. Al revés, un fallo entre medio
    // deja la base apuntando a un fichero que ya no existe.
    const anterior = await ponerAvatar(locals.usuario.id, nombre);
    borrarImagenSubida(anterior, dir);

    return { hechoAvatar: m.ruta_avatar_actualizado() };
  },

  quitarAvatar: async ({ locals }) => {
    if (!locals.usuario) return fail(401, { error: m.error_sesion_caducada() });
    const anterior = await ponerAvatar(locals.usuario.id, null);
    borrarImagenSubida(anterior, directorioAvatares());
    return { hechoAvatar: m.ruta_avatar_quitado() };
  }
};
