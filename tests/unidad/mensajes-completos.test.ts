import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Todo `src/`, menos lo generado por Paraglide: ahí los mensajes aparecen por
 * definición y cualquier clave parecería viva.
 */
function archivosDeSrc(dir = new URL('../../src/', import.meta.url).pathname): string[] {
  const salida: string[] = [];
  for (const entrada of readdirSync(dir)) {
    if (entrada === 'paraglide') continue;
    const ruta = join(dir, entrada);
    if (statSync(ruta).isDirectory()) salida.push(...archivosDeSrc(ruta));
    else if (/\.(svelte|ts)$/.test(entrada)) salida.push(ruta);
  }
  return salida;
}

/**
 * Las dos tablas de mensajes dicen lo mismo, con otras palabras.
 *
 * Paraglide avisa al compilar cuando falta una clave, pero ese aviso se lee una
 * vez y se sigue de largo. Acá es CI en rojo, que es lo único que frena un
 * commit con media pantalla sin traducir.
 *
 * `$schema` no es un mensaje: es la línea que le dice al editor qué formato es.
 */
const SIN_MENSAJE = new Set(['$schema']);

function claves(idioma: string): string[] {
  const ruta = new URL(`../../messages/${idioma}.json`, import.meta.url);
  const tabla = JSON.parse(readFileSync(ruta, 'utf8')) as Record<string, unknown>;
  return Object.keys(tabla).filter((k) => !SIN_MENSAJE.has(k)).sort();
}

describe('el catálogo de mensajes', () => {
  const es = claves('es');
  const en = claves('en');

  it('no le falta ninguna clave al inglés', () => {
    expect(es.filter((k) => !en.includes(k))).toEqual([]);
  });

  it('el inglés no tiene claves que el castellano no tenga', () => {
    // Este lado importa tanto como el otro y por otro motivo: el castellano es
    // el idioma de origen, así que una clave que solo existe en inglés es una
    // que se renombró en el origen y quedó huérfana. No la ve nadie y no se
    // borra nunca.
    expect(en.filter((k) => !es.includes(k))).toEqual([]);
  });

  it('ninguna clave quedó sin usar', () => {
    /*
      El otro lado del problema, y el que no avisa nadie: reescribir una frase
      deja su clave vieja en las dos tablas, traducida y muerta. Paraglide no se
      queja —una clave sin llamador es perfectamente válida— y con novecientas
      cadenas por delante el catálogo se llena de fósiles que igual hay que
      traducir cada vez que alguien repasa el inglés.

      Aparecieron dos en un solo archivo: `obra_en_todas_tus_listas` y
      `obra_borrar_vuelta_pierde_nota`, las dos superadas por una frase con
      variantes de plural.

      Se busca `m.<clave>(` porque así es como se llaman siempre: el catálogo se
      importa como `m` en los ciento y pico de sitios que lo usan.
    */
    const fuente = archivosDeSrc()
      .map((f) => readFileSync(f, 'utf8'))
      .join('\n');

    const muertas = es.filter((clave) => !fuente.includes(`m.${clave}(`));
    expect(muertas, `claves sin llamador:\n${muertas.join('\n')}`).toEqual([]);
  });

  it('ninguna traducción quedó igual que el original por descuido', () => {
    // Solo señala las que además son largas: «Email» es idéntica en los dos
    // idiomas y está bien, pero una frase entera repetida es una que se copió y
    // no se tradujo.
    const es_ = JSON.parse(readFileSync(new URL('../../messages/es.json', import.meta.url), 'utf8'));
    const en_ = JSON.parse(readFileSync(new URL('../../messages/en.json', import.meta.url), 'utf8'));

    const iguales = es.filter(
      (k) => typeof es_[k] === 'string' && es_[k] === en_[k] && es_[k].length > 25
    );
    expect(iguales).toEqual([]);
  });
});
