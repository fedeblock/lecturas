import { redirect, type Handle } from '@sveltejs/kit';
import { validarSesion, COOKIE_SESION } from '$lib/server/auth/session';

const RUTAS_PUBLICAS = ['/entrar'];

export const handle: Handle = async ({ event, resolve }) => {
  const id = event.cookies.get(COOKIE_SESION);
  const sesion = id ? await validarSesion(id) : null;
  event.locals.usuario = sesion?.usuario ?? null;

  if (!event.locals.usuario && !RUTAS_PUBLICAS.includes(event.url.pathname)) {
    throw redirect(303, '/entrar');
  }
  return resolve(event);
};
