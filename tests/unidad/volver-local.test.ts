import { describe, it, expect } from 'vitest';

import { destinoLocal as destinoDe } from '../../src/lib/server/volver';

/**
 * La guarda de `volver`, que ahora comparten los endpoints del tema y del idioma.
 *
 * Se prueba la EXPRESIÓN y no el endpoint porque lo que falló es la expresión:
 * `startsWith('//')` tapaba una de las dos formas de escribir un destino externo
 * con una sola barra inicial y dejaba pasar la otra. Un test de integración del
 * endpoint no distingue «la guarda es correcta» de «SvelteKit rechazó el POST».
 *
 * Estaba COPIADA acá, y era deliberado mientras el original vivía dentro del
 * endpoint del tema y no se podía importar sin arrastrar SvelteKit. Con la
 * guarda en `$lib/server/volver` la copia ya no compra nada y sí puede quedarse
 * vieja, así que esto importa la de verdad.
 */

describe('a dónde vuelve un selector', () => {
  it('acepta una ruta local', () => {
    expect(destinoDe('/')).toBe('/');
    expect(destinoDe('/perfil')).toBe('/perfil');
    expect(destinoDe('/explorar/etiqueta/7?ipagina=2')).toBe('/explorar/etiqueta/7?ipagina=2');
  });

  it('rechaza una URL absoluta', () => {
    expect(destinoDe('https://evil.com')).toBe('/');
    expect(destinoDe('http://evil.com/x')).toBe('/');
  });

  it('rechaza las dos escrituras de un destino externo con una sola barra', () => {
    // `//host` es relativa al protocolo. `/\host` es lo mismo escrito distinto: el
    // parseo de WHATWG trata la contrabarra como barra para los esquemas
    // especiales, así que `new URL('/\\evil.com', 'https://servidor:3000/')` da
    // `https://evil.com/`. Esta segunda pasaba la guarda original.
    expect(destinoDe('//evil.com')).toBe('/');
    expect(destinoDe('/\\evil.com')).toBe('/');
    expect(destinoDe('/\\\\evil.com')).toBe('/');
    expect(destinoDe('\\/evil.com')).toBe('/');
  });

  it('y la premisa es la que dice el comentario: el navegador se va del sitio', () => {
    expect(new URL('/\\evil.com', 'https://servidor:3000/').href).toBe('https://evil.com/');
    expect(new URL('//evil.com', 'https://servidor:3000/').href).toBe('https://evil.com/');
  });
});
