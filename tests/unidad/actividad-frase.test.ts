import { describe, it, expect, afterEach } from 'vitest';
import { fraseDe, HUECO } from '../../src/lib/actividad-frase';
import { overwriteGetLocale } from '../../src/lib/paraglide/runtime.js';
import type { Evento, TipoEvento } from '../../src/lib/actividad-tipos';

const base: Evento = {
  fecha: new Date('2026-03-01T10:00:00Z'), tipo: 'resena',
  actorId: 1, actorNombre: 'Fede', actorAvatar: null,
  obraId: 5, edicionId: null, titulo: 'Dune', refId: '7', extra: {}
};
const ev = (over: Partial<Evento>): Evento => ({ ...base, ...over });

/**
 * Fuerza el idioma de los mensajes para una prueba.
 *
 * Fuera de un pedido no hay `AsyncLocalStorage` con idioma puesto, así que
 * `getLocale` cae por la cadena hasta `baseLocale` y todo sale en castellano.
 * Eso es lo que se quiere por defecto; para mirar el inglés hay que decirlo.
 */
function enIdioma(idioma: 'es' | 'en') {
  overwriteGetLocale(() => idioma);
}
afterEach(() => enIdioma('es'));

describe('fraseDe', () => {
  it('una reseña enlaza a la obra y nombra el libro una sola vez', () => {
    const f = fraseDe(ev({ tipo: 'resena' }));
    expect(f.objeto).toBe('Dune');
    expect(f.href).toBe('/obra/5');
    expect(f.plantilla).toBe(`${HUECO.sujeto} reseñó ${HUECO.objeto}`);
  });

  it('una lista enlaza a la lista, no a una obra', () => {
    const f = fraseDe(ev({
      tipo: 'lista', obraId: null, titulo: null, extra: { lista: 'Para el verano', listaId: 3 }
    }));
    expect(f.objeto).toBe('Para el verano');
    expect(f.href).toBe('/listas/3');
  });

  it('una ráfaga de una se dibuja como alta normal', () => {
    const f = fraseDe(ev({ tipo: 'alta', extra: { cuantos: 1, muestra: [] } }));
    expect(f.objeto).toBe('Dune');
    expect(f.href).toBe('/obra/5');
  });

  it('una ráfaga de varias dice la cifra y no enlaza', () => {
    const f = fraseDe(ev({
      tipo: 'alta', obraId: null, titulo: null, extra: { cuantos: 1846, muestra: [] }
    }));
    expect(f.objeto).toBe('1.846 libros');
    expect(f.href).toBeNull();
  });

  it('nunca dice «1 libros»', () => {
    // Ahora lo decide `Intl.PluralRules` a través de las variantes del mensaje,
    // y no un `if` en `plural.ts`. La prueba se queda porque lo que fija es la
    // frase que ve una persona, no cómo se elige.
    const dos = fraseDe(ev({
      tipo: 'alta', obraId: null, titulo: null, extra: { cuantos: 2, muestra: [] }
    }));
    expect(dos.objeto).toBe('2 libros');
  });

  it('y en inglés tampoco dice «1 books»', () => {
    enIdioma('en');
    const una = fraseDe(ev({
      tipo: 'alta', obraId: null, titulo: null, extra: { cuantos: 1, muestra: [] }
    }));
    const varias = fraseDe(ev({
      tipo: 'alta', obraId: null, titulo: null, extra: { cuantos: 1846, muestra: [] }
    }));
    expect(una.objeto).toBe('1 book');
    // Y con la coma de miles del inglés, no con el punto del castellano.
    expect(varias.objeto).toBe('1,846 books');
  });

  it('un evento sin obra ni título no inventa un enlace', () => {
    const f = fraseDe(ev({ tipo: 'termino', obraId: null, titulo: null }));
    expect(f.objeto).toBeNull();
    expect(f.href).toBeNull();
  });

  it('un ítem de lista dice el libro una vez y la lista una vez', () => {
    /*
      El verbo era «agregó a una lista» y la plantilla añadía además «a <lista>»,
      así que salía «Fede agregó a una lista Dune a Para el verano»: la lista
      anunciada dos veces y el título partiendo la frase por la mitad.

      Ahora la frase entera está en el mensaje, así que lo que hay que fijar es
      que tenga UN hueco de objeto y UNO de destino, y ninguna palabra suelta que
      vuelva a nombrar la lista.
    */
    const f = fraseDe(ev({ tipo: 'lista_item', extra: { lista: 'Para el verano', listaId: 3 } }));
    expect(f.objeto).toBe('Dune');
    expect(f.plantilla).toBe(`${HUECO.sujeto} agregó ${HUECO.objeto} a ${HUECO.destino}`);
    expect(f.plantilla).not.toContain('lista');
  });

  it('se presta y se recomienda A alguien, pero se recupera DE alguien', () => {
    // Con un «a» fijo, el muro decía «Marina recuperó El círculo oscuro a Tomás
    // Rey». La preposición ya no la elige nadie: viene dentro de la frase, y por
    // eso ahora se comprueba sobre la plantilla y no sobre un campo aparte.
    expect(fraseDe(ev({ tipo: 'presto' })).plantilla).toContain(`a ${HUECO.destino}`);
    expect(fraseDe(ev({ tipo: 'recomendo' })).plantilla).toContain(`a ${HUECO.destino}`);
    expect(fraseDe(ev({ tipo: 'devolvio' })).plantilla).toContain(`de ${HUECO.destino}`);
  });

  it('en inglés la preposición es la del inglés, y va donde el inglés la pone', () => {
    // Es la prueba de que el cambio sirvió para algo: con la frase armada por
    // partes, «recuperó ... de» se habría traducido pieza a pieza y el muro
    // habría dicho «got back Dune from Tomás».
    enIdioma('en');
    expect(fraseDe(ev({ tipo: 'presto' })).plantilla)
      .toBe(`${HUECO.sujeto} lent ${HUECO.objeto} to ${HUECO.destino}`);
    expect(fraseDe(ev({ tipo: 'devolvio' })).plantilla)
      .toBe(`${HUECO.sujeto} got ${HUECO.objeto} back from ${HUECO.destino}`);
  });

  it('los eventos sin otra persona no llevan hueco de destino', () => {
    // Si lo llevaran, la frase terminaría en un «a» suelto.
    for (const tipo of ['alta', 'baja', 'termino', 'resena', 'nota', 'pendiente'] as const) {
      expect(fraseDe(ev({ tipo })).plantilla, tipo).not.toContain(HUECO.destino);
    }
  });

  it('los trece tipos tienen frase, en los dos idiomas', () => {
    const tipos: TipoEvento[] = [
      'alta', 'baja', 'pendiente', 'empezo', 'termino', 'abandono',
      'resena', 'nota', 'lista', 'lista_item', 'presto', 'devolvio', 'recomendo'
    ];
    expect(tipos).toHaveLength(13);

    for (const idioma of ['es', 'en'] as const) {
      enIdioma(idioma);
      for (const tipo of tipos) {
        const f = fraseDe(ev({ tipo, extra: { cuantos: 1, muestra: [], lista: 'X', listaId: 1 } }));
        // Sujeto y objeto los tienen los trece. El destino solo cuatro, así que
        // no se exige acá.
        expect(f.plantilla, `«${tipo}» en ${idioma} sin hueco de sujeto`)
          .toContain(HUECO.sujeto);
        expect(f.plantilla, `«${tipo}» en ${idioma} sin hueco de objeto`)
          .toContain(HUECO.objeto);
        // Y que quede algo de texto además de los huecos: un mensaje vacío
        // pasaría las dos comprobaciones de arriba si tuviera solo los huecos.
        expect(f.plantilla.replace(HUECO.sujeto, '').replace(HUECO.objeto, '').trim().length,
          `«${tipo}» en ${idioma} no dice nada entre los huecos`).toBeGreaterThan(0);
      }
    }
  });
});
