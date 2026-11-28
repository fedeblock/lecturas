import { fail, redirect } from '@sveltejs/kit';
import { m } from '$lib/paraglide/messages.js';
import { enlaceVigente, usarEnlace } from '$lib/server/auth/enlaces';
import { ErrorAltaUsuario, MINIMO_PASSWORD } from '$lib/server/admin/usuarios';
import type { Actions, PageServerLoad } from './$types';

/*
  Pública: quien llega acá no puede entrar todavía. Lo que la protege es el
  token, y por eso la respuesta ni se guarda en caché ni deja salir la URL en el
  Referer.

  Abrirla NO consume el enlace: hay lectores de correo que visitan los enlaces
  solos, y gastarían el único uso antes de que la persona lo vea.
*/
export const load: PageServerLoad = async ({ params, setHeaders }) => {
  setHeaders({ 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' });
  const de = await enlaceVigente(params.token);
  return { valido: de !== null, email: de?.email ?? null, minimoPassword: MINIMO_PASSWORD };
};

export const actions: Actions = {
  default: async ({ params, request }) => {
    const datos = await request.formData();
    const nueva = String(datos.get('nueva') ?? '');
    if (nueva !== String(datos.get('repetida') ?? '')) {
      return fail(400, { error: m.clave_no_coinciden() });
    }
    let hecho: boolean;
    try {
      hecho = await usarEnlace(params.token, nueva);
    } catch (e) {
      if (e instanceof ErrorAltaUsuario) return fail(400, { error: e.message });
      throw e;
    }
    if (!hecho) return fail(400, { error: m.clave_enlace_invalido() });
    // Sin iniciar sesión sola: entrar con la contraseña nueva es lo que prueba
    // que quedó bien.
    redirect(303, '/entrar?clave=guardada');
  }
};
