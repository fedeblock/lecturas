import { defineCustomServerStrategy, isLocale } from '$lib/paraglide/runtime.js';
import type { Locale } from '$lib/paraglide/runtime.js';

/**
 * El idioma de cada pedido, puesto por `hooks.server.ts` y leído por la
 * estrategia `custom-usuario`.
 *
 * Existe por un desencuentro de interfaces: `defineCustomServerStrategy` recibe
 * el `Request`, no el `event` de SvelteKit, así que no puede llegar a
 * `locals.usuario`. Y el `handle` ya validó la sesión antes de resolver. Sin
 * este puente, la estrategia tendría que releer la cookie y volver a llamar a
 * `validarSesion`: una consulta más por pedido para un dato que ya estaba en la
 * mano.
 *
 * Es un `WeakMap` y no un `Map` para que nada quede retenido: la entrada se va
 * con el pedido, sin tener que acordarse de borrarla.
 *
 * Que la clave ACIERTE no es obvio y está verificado, porque el modo de fallo es
 * silencioso: `paraglideMiddleware` le pasa a `shouldRedirect` —y de ahí a
 * `getLocale`— el `request` ORIGINAL; el clon (`cloneRequestWithFallback`) recién
 * se arma después, para el `resolve`. Si algún día eso cambiara, el `WeakMap`
 * fallaría, la cadena caería a `preferredLanguage` y la app seguiría
 * funcionando: solo se vería mal para quien eligió un idioma distinto al de su
 * navegador. Lo cubre `tests/integracion/idioma-de-la-interfaz.test.ts`.
 */
const PORPEDIDO = new WeakMap<Request, Locale>();

/**
 * Anota el idioma de esta cuenta para este pedido.
 *
 * Un idioma nulo —la cuenta sigue al navegador— no anota nada, que es
 * exactamente lo que hace avanzar la cadena hasta `preferredLanguage`.
 */
export function anotarIdioma(request: Request, idioma: string | null | undefined): void {
  if (idioma && isLocale(idioma)) PORPEDIDO.set(request, idioma);
}

defineCustomServerStrategy('custom-usuario', {
  getLocale: (request) => (request ? PORPEDIDO.get(request) : undefined)
});
