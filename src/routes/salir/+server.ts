import { redirect } from '@sveltejs/kit';
import { invalidarSesion, COOKIE_SESION } from '$lib/server/auth/session';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ cookies }) => {
  const id = cookies.get(COOKIE_SESION);
  if (id) await invalidarSesion(id);
  cookies.delete(COOKIE_SESION, { path: '/' });
  throw redirect(303, '/entrar');
};
