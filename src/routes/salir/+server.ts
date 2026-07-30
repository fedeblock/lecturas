import { redirect } from '@sveltejs/kit';
import { invalidarSesion, COOKIE_SESION, cookieSegura } from '$lib/server/auth/session';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ cookies }) => {
  const id = cookies.get(COOKIE_SESION);
  if (id) await invalidarSesion(id);
  // Los atributos tienen que coincidir con los del `set`, o el navegador
  // trata la cookie de borrado como otra distinta y la sesión no se cierra.
  cookies.delete(COOKIE_SESION, { path: '/', httpOnly: true, sameSite: 'lax', secure: cookieSegura() });
  throw redirect(303, '/entrar');
};
