import { fail, redirect } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { usuario } from '$lib/server/db/schema';
import { verificarPassword, hashSenuelo } from '$lib/server/auth/password';
import { crearSesion, COOKIE_SESION } from '$lib/server/auth/session';
import type { Actions } from './$types';

export const actions: Actions = {
  default: async ({ request, cookies }) => {
    const datos = await request.formData();
    const email = String(datos.get('email') ?? '').trim().toLowerCase();
    const password = String(datos.get('password') ?? '');

    if (!email || !password) {
      return fail(400, { error: 'Completá el email y la contraseña.', email });
    }

    const [u] = await db.select().from(usuario).where(eq(usuario.email, email)).limit(1);

    // Verificamos siempre contra un hash real de argon2 — el del usuario si
    // existe y está activo, o uno señuelo si no — para pagar el mismo costo
    // en ambos casos. Así ni el mensaje (idéntico) ni el tiempo de respuesta
    // revelan qué emails tienen cuenta.
    const hashObjetivo = u && u.activo ? u.hashPassword : await hashSenuelo();
    const passwordCorrecta = await verificarPassword(hashObjetivo, password);

    if (!u || !u.activo || !passwordCorrecta) {
      return fail(400, { error: 'Email o contraseña incorrectos.', email });
    }

    const s = await crearSesion(u.id);
    cookies.set(COOKIE_SESION, s.id, {
      path: '/', httpOnly: true, sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production', expires: s.expira
    });
    throw redirect(303, '/');
  }
};
