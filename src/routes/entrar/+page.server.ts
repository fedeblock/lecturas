import { fail, redirect } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { usuario } from '$lib/server/db/schema';
import { verificarPassword } from '$lib/server/auth/password';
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

    // Mismo mensaje para usuario inexistente y contraseña incorrecta: no
    // revelamos qué emails tienen cuenta.
    if (!u || !u.activo || !(await verificarPassword(u.hashPassword, password))) {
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
