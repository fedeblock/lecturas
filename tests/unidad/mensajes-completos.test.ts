import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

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
