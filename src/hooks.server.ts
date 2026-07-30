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

  // El tema elegido se emite en `<html>` DESDE EL SERVIDOR.
  //
  // Va acá y no en el layout por dos razones que se pueden comprobar mirando la
  // página: el fondo y la tinta se declaran en `body`, que es el PADRE de `.app`,
  // así que poner el atributo en `.app` daría tinta clara sobre fondo claro; y
  // resolverlo en el cliente produciría un destello de la paleta equivocada en
  // cada carga, que es justo lo que no se le hace a alguien que abre la app de
  // noche.
  //
  // Con `sistema` —el valor por defecto— NO se emite el atributo: ahí manda
  // `prefers-color-scheme`, que es lo que sigue al teléfono cuando se pone en
  // oscuro. Emitir `data-tema="sistema"` no serviría: el CSS declara escapes para
  // 'dia' y 'noche', y `[data-tema]` a secas solo redeclara los alias.
  const tema = event.locals.usuario?.tema;
  const atributo = tema === 'dia' || tema === 'noche' ? ` data-tema="${tema}"` : '';

  return resolve(event, {
    transformPageChunk: ({ html }) => html.replace('%tema%', atributo)
  });
};
