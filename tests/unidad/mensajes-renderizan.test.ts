import { describe, it, expect, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import * as mensajes from '../../src/lib/paraglide/messages.js';
import { overwriteGetLocale, locales } from '../../src/lib/paraglide/runtime.js';

/**
 * Cada mensaje del catálogo, llamado de verdad, en los dos idiomas.
 *
 * Existe por un hueco que ninguna otra prueba cubre: **los mensajes que solo
 * aparecen después de un POST**. Los avisos de «sincronización completa», «lote
 * revertido», «contraseña cambiada» o «este ISBN ya se escaneó» viven detrás de
 * un `{#if form?...}`, así que la prueba de fuga en inglés —que navega— no llega
 * a ninguno. Y son, justamente, los más complicados del catálogo: varios
 * parámetros a la vez y encima con variantes de plural.
 *
 * El modo de fallo que atrapa es el peor de todos porque no rompe nada: un
 * parámetro que no coincide entre la declaración del mensaje y la llamada sale
 * como `undefined` en medio de la frase, en producción, y en CI todo verde.
 *
 * Se le pasa un centinela a cada parámetro y se comprueba que vuelva. Si el
 * nombre no coincide, el hueco queda sin rellenar o sale `undefined`, y las dos
 * cosas se ven.
 */

type Variante = { match: Record<string, string> };

/** Los nombres de parámetro que usa un mensaje, sea simple o con variantes. */
function parametrosDe(valor: unknown): string[] {
  const cuerpos: string[] = [];
  if (typeof valor === 'string') cuerpos.push(valor);
  else if (Array.isArray(valor)) {
    for (const v of valor as Variante[]) cuerpos.push(...Object.values(v.match ?? {}));
  }

  const nombres = new Set<string>();
  for (const cuerpo of cuerpos) {
    for (const [, nombre] of cuerpo.matchAll(/\{(\w+)\}/g)) nombres.add(nombre);
  }
  return [...nombres];
}

const CENTINELA = '⟪valor⟫';

/**
 * Los que eligen una variante tienen que recibir un NÚMERO: con el centinela,
 * `Intl.PluralRules` no puede decidir y el mensaje elegiría siempre `other`.
 * Se prueban con 1 y con 2 para recorrer las dos ramas.
 */
const ES_CANTIDAD = /^(cantidad|cuantos|cuantas|n|total|movidos|lote|max)$/;

function argumentos(claves: string[], cantidad: number): Record<string, unknown> {
  return Object.fromEntries(
    claves.map((k) => [k, ES_CANTIDAD.test(k) ? cantidad : CENTINELA])
  );
}

const catalogo = JSON.parse(
  readFileSync(new URL('../../messages/es.json', import.meta.url), 'utf8')
) as Record<string, unknown>;

const CLAVES = Object.keys(catalogo).filter((k) => k !== '$schema');

describe('todos los mensajes se renderizan', () => {
  afterEach(() => overwriteGetLocale(() => 'es'));

  it('ninguno deja un hueco sin rellenar ni escribe «undefined»', () => {
    const rotos: string[] = [];

    for (const idioma of locales) {
      overwriteGetLocale(() => idioma);

      for (const clave of CLAVES) {
        const fn = (mensajes as Record<string, unknown>)[clave];
        if (typeof fn !== 'function') {
          rotos.push(`${clave} · no existe como función en el catálogo compilado`);
          continue;
        }

        const params = parametrosDe(catalogo[clave]);

        // Con 1 y con 2: las dos ramas de cualquier variante de plural.
        for (const cantidad of [1, 2]) {
          let salida: string;
          try {
            salida = (fn as (a?: unknown) => string)(argumentos(params, cantidad));
          } catch (e) {
            rotos.push(`${clave} (${idioma}, n=${cantidad}) · tiró: ${(e as Error).message}`);
            continue;
          }

          if (salida.includes('undefined')) {
            rotos.push(`${clave} (${idioma}, n=${cantidad}) · «${salida}»`);
          }
          // Un hueco sin rellenar sale tal cual, con sus llaves.
          if (/\{\w+\}/.test(salida)) {
            rotos.push(`${clave} (${idioma}, n=${cantidad}) · hueco sin rellenar: «${salida}»`);
          }
          if (salida.trim() === '') {
            rotos.push(`${clave} (${idioma}, n=${cantidad}) · vacío`);
          }
        }
      }
    }

    expect(rotos, `mensajes rotos:\n${rotos.join('\n')}`).toEqual([]);
  });

  it('los dos idiomas piden los mismos parámetros', () => {
    /*
      Una traducción puede olvidarse un hueco o inventarse otro, y eso no lo ve
      nadie: el llamador pasa lo que pide el castellano, y en inglés ese
      parámetro sobra —silencioso— o falta —`undefined` en pantalla—.
    */
    const en = JSON.parse(
      readFileSync(new URL('../../messages/en.json', import.meta.url), 'utf8')
    ) as Record<string, unknown>;

    const distintos = CLAVES.filter((clave) => {
      const a = parametrosDe(catalogo[clave]).sort().join(',');
      const b = parametrosDe(en[clave]).sort().join(',');
      return a !== b;
    }).map((clave) => {
      const a = parametrosDe(catalogo[clave]).sort().join(',') || '—';
      const b = parametrosDe(en[clave]).sort().join(',') || '—';
      return `${clave} · es: ${a} · en: ${b}`;
    });

    expect(distintos, `parámetros que no coinciden:\n${distintos.join('\n')}`).toEqual([]);
  });
});
