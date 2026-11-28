import { fail, redirect } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { usuario } from '$lib/server/db/schema';
import { verificarPassword, hashSenuelo } from '$lib/server/auth/password';
import { crearSesion, COOKIE_SESION, cookieSegura } from '$lib/server/auth/session';
import { intentosDeAcceso } from '$lib/server/auth/intentos';
// El mensaje se resuelve acá y no en la plantilla porque el error viaja en el
// `fail`, ya redactado. El middleware tiene el idioma puesto para este pedido,
// así que `m.*()` en el servidor devuelve el del usuario que está entrando —o
// el de su navegador, que en `/entrar` es lo único que hay.
import { m } from '$lib/paraglide/messages.js';
import type { Actions } from './$types';

export const actions: Actions = {
  default: async ({ request, cookies }) => {
    const datos = await request.formData();
    const email = String(datos.get('email') ?? '').trim().toLowerCase();
    const password = String(datos.get('password') ?? '');

    if (!email || !password) {
      return fail(400, { error: m.entrar_error_faltan_datos(), email });
    }

    // Ningún email real pasa de 254 caracteres, y lo que se cuenta se guarda en
    // memoria: sin este tope, cada petición podría dejar ahí varios megas.
    if (email.length > 254) {
      return fail(400, { error: m.entrar_error_credenciales(), email: '' });
    }

    const [u] = await db.select().from(usuario).where(eq(usuario.email, email)).limit(1);

    // Antes de gastar un argon2: pasado el límite no se verifica nada. Se
    // responde igual tenga cuenta el email o no, para no delatar cuáles la
    // tienen.
    if (!intentosDeAcceso.intentar(email, Boolean(u))) {
      return fail(429, { error: m.entrar_error_demasiados(), email });
    }

    // Verificamos siempre contra un hash real de argon2 — el del usuario si
    // existe y está activo, o uno señuelo si no — para pagar el mismo costo
    // en ambos casos. Así ni el mensaje (idéntico) ni el tiempo de respuesta
    // revelan qué emails tienen cuenta.
    const hashObjetivo = u && u.activo ? u.hashPassword : await hashSenuelo();
    const passwordCorrecta = await verificarPassword(hashObjetivo, password);

    if (!u || !u.activo || !passwordCorrecta) {
      return fail(400, { error: m.entrar_error_credenciales(), email });
    }

    intentosDeAcceso.olvidar(email);
    const s = await crearSesion(u.id);
    cookies.set(COOKIE_SESION, s.id, {
      path: '/', httpOnly: true, sameSite: 'lax',
      secure: cookieSegura(), expires: s.expira
    });
    throw redirect(303, '/');
  }
};
