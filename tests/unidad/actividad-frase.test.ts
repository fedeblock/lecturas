import { describe, it, expect } from 'vitest';
import { fraseDe } from '../../src/lib/actividad-frase';
import type { Evento, TipoEvento } from '../../src/lib/actividad-tipos';

const base: Evento = {
  fecha: new Date('2026-03-01T10:00:00Z'), tipo: 'resena',
  actorId: 1, actorNombre: 'Fede', actorAvatar: null,
  obraId: 5, edicionId: null, titulo: 'Dune', refId: '7', extra: {}
};
const ev = (over: Partial<Evento>): Evento => ({ ...base, ...over });

describe('fraseDe', () => {
  it('una reseña dice el verbo y enlaza a la obra', () => {
    expect(fraseDe(ev({ tipo: 'resena' })))
      .toEqual({ verbo: 'reseñó', objeto: 'Dune', href: '/obra/5', preposicion: null });
  });

  it('una lista enlaza a la lista, no a una obra', () => {
    expect(fraseDe(ev({
      tipo: 'lista', obraId: null, titulo: null, extra: { lista: 'Para el verano', listaId: 3 }
    }))).toEqual({
      verbo: 'armó la lista', objeto: 'Para el verano', href: '/listas/3', preposicion: null
    });
  });

  it('una ráfaga de una se dibuja como alta normal', () => {
    expect(fraseDe(ev({ tipo: 'alta', extra: { cuantos: 1, muestra: [] } })))
      .toEqual({ verbo: 'agregó', objeto: 'Dune', href: '/obra/5', preposicion: null });
  });

  it('una ráfaga de varias dice la cifra y no enlaza', () => {
    expect(fraseDe(ev({
      tipo: 'alta', obraId: null, titulo: null, extra: { cuantos: 1846, muestra: [] }
    }))).toEqual({ verbo: 'agregó', objeto: '1.846 libros', href: null, preposicion: null });
  });

  it('nunca dice «1 libros»', () => {
    // La ráfaga de una lleva el título puesto justo para esto: la consulta la
    // deja distinguible, y acá se aprovecha.
    const dos = fraseDe(ev({
      tipo: 'alta', obraId: null, titulo: null, extra: { cuantos: 2, muestra: [] }
    }));
    expect(dos.objeto).toBe('2 libros');
  });

  it('un evento sin obra ni título no inventa un enlace', () => {
    expect(fraseDe(ev({ tipo: 'termino', obraId: null, titulo: null }))).toEqual({
      verbo: 'terminó', objeto: null, href: null, preposicion: null
    });
  });

  it('un ítem de lista dice el libro una vez y la lista una vez', () => {
    /*
      El verbo era «agregó a una lista» y la plantilla añadía además «a <lista>»,
      así que salía «Fede agregó a una lista Dune a Para el verano»: la lista
      anunciada dos veces y el título partiendo la frase por la mitad. Se veía en
      el inicio y en cada perfil, y el bucle de los trece tipos de más abajo no lo
      atrapaba porque solo comprueba que el verbo no esté vacío.

      La plantilla dibuja «{verbo} {objeto} {preposicion} {lista}», así que lo que
      esto fija es que el verbo NO lleve la lista dentro.
    */
    const f = fraseDe(ev({
      tipo: 'lista_item', extra: { lista: 'Para el verano', listaId: 3 }
    }));
    expect(f).toEqual({
      verbo: 'agregó', objeto: 'Dune', href: '/obra/5', preposicion: 'a'
    });
    expect(f.verbo).not.toContain('lista');
  });

  it('se presta y se recomienda A alguien, pero se recupera DE alguien', () => {
    // Con un «a» fijo, el muro decía «Marina recuperó El círculo oscuro a Tomás
    // Rey». La preposición la decide el verbo, no la plantilla.
    expect(fraseDe(ev({ tipo: 'presto' })).preposicion).toBe('a');
    expect(fraseDe(ev({ tipo: 'recomendo' })).preposicion).toBe('a');
    expect(fraseDe(ev({ tipo: 'devolvio' })).preposicion).toBe('de');
  });

  it('los eventos sin otra persona no llevan preposición', () => {
    // Si la llevaran, la plantilla dibujaría un «a» suelto al final de la frase.
    for (const tipo of ['alta', 'baja', 'termino', 'resena', 'nota', 'pendiente'] as const) {
      expect(fraseDe(ev({ tipo })).preposicion, tipo).toBeNull();
    }
  });

  it('los trece tipos tienen verbo', () => {
    const tipos: TipoEvento[] = [
      'alta', 'baja', 'pendiente', 'empezo', 'termino', 'abandono',
      'resena', 'nota', 'lista', 'lista_item', 'presto', 'devolvio', 'recomendo'
    ];
    expect(tipos).toHaveLength(13);
    for (const tipo of tipos) {
      const f = fraseDe(ev({ tipo, extra: { cuantos: 1, muestra: [], lista: 'X', listaId: 1 } }));
      expect(f.verbo, `falta el verbo de «${tipo}»`).toBeTruthy();
    }
  });
});
