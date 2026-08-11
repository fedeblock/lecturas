import { defineCustomClientStrategy } from '$lib/paraglide/runtime.js';

/**
 * En el cliente, el idioma sale del `<html lang>` que emitió el servidor.
 *
 * La estrategia se llama igual que la del servidor —`custom-usuario`— y eso es
 * deliberado: Paraglide guarda las definiciones de servidor y de cliente en dos
 * mapas distintos, así que un mismo nombre en la cadena se resuelve con la que
 * corresponda al entorno. Un nombre por entorno obligaría a poner los dos en la
 * cadena y a razonar sobre su orden.
 *
 * Sin esto, en el navegador la cadena caería a `preferredLanguage` y leería
 * `navigator.languages`. Para quien eligió un idioma DISTINTO al de su navegador
 * —una cuenta en inglés en un teléfono en español— el cliente contradiría al
 * servidor: hidratación con textos cruzados. El atributo, en cambio, ya trae la
 * decisión tomada.
 *
 * `setLocale` escribe el atributo y nada más. El cambio de idioma de verdad es
 * un POST a `/perfil` que redirige, igual que el tema, así que la página vuelve
 * renderizada por el servidor y no hay estado de cliente que sincronizar.
 */
defineCustomClientStrategy('custom-usuario', {
  getLocale: () => document.documentElement.lang || undefined,
  setLocale: (locale) => {
    document.documentElement.lang = locale;
  }
});
