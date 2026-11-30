import { redirect, type Handle } from '@sveltejs/kit';
import { validarSesion, COOKIE_SESION } from '$lib/server/auth/session';
import { anotarIdioma } from '$lib/server/idioma';
import { paraglideMiddleware } from '$lib/paraglide/server';
import { autenticarOpds, esRutaOpds } from '$lib/server/opds/acceso';

const RUTAS_PUBLICAS = ['/entrar', '/manifest.webmanifest'];
/** La página del enlace de acceso, y ninguna otra que cuelgue de `/clave/`. */
const PAGINA_DEL_ENLACE = /^\/clave\/[^/]+$/;

export const handle: Handle = async ({ event, resolve }) => {
  const id = event.cookies.get(COOKIE_SESION);
  const sesion = id ? await validarSesion(id) : null;
  event.locals.usuario = sesion?.usuario ?? null;

  if (esRutaOpds(event.url.pathname)) {
    const headers = { 'cache-control': 'private, no-store' };
    if (!['GET', 'HEAD'].includes(event.request.method)) {
      return new Response(null, { status: 405, headers: { ...headers, allow: 'GET, HEAD' } });
    }
    if (event.request.headers.has('authorization')) event.locals.usuario = await autenticarOpds(event.request);
    if (!event.locals.usuario) return new Response(null, {
      status: 401,
      headers: { ...headers, 'www-authenticate': 'Basic realm="Lecturas OPDS", charset="UTF-8"' }
    });
  }

  const publica = RUTAS_PUBLICAS.includes(event.url.pathname) || PAGINA_DEL_ENLACE.test(event.url.pathname);
  if (!event.locals.usuario && !publica) {
    throw redirect(303, '/entrar');
  }

  // El idioma de la cuenta, anotado ANTES de que el middleware resuelva. La
  // estrategia `custom-usuario` lo va a buscar por este mismo `request`, y en
  // nulo no anota nada: ahí decide el `Accept-Language`, que es lo único que
  // hay en `/entrar`, donde todavía no hay cuenta.
  anotarIdioma(event.request, event.locals.usuario?.idioma);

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

  // `%lang%` viaja en el MISMO `transformPageChunk` que `%tema%`, y no en uno
  // propio: SvelteKit admite un solo `resolve` por `handle`, y los dos
  // marcadores están en la misma etiqueta `<html>` de `app.html`.
  //
  // Sin `%dir%`: español e inglés son los dos de izquierda a derecha, y un
  // marcador que siempre vale `ltr` es ruido en la plantilla.
  return paraglideMiddleware(event.request, ({ locale }) =>
    resolve(event, {
      transformPageChunk: ({ html }) =>
        html.replace('%tema%', atributo).replace('%lang%', locale)
    })
  );
};
