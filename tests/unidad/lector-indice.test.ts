import { describe, it, expect } from 'vitest';
import { aplanarIndice } from '../../src/lib/lector/indice';

describe('aplanarIndice', () => {
  it('deja una lista plana como está', () => {
    expect(aplanarIndice([
      { label: 'Uno', href: 'a.xhtml' },
      { label: 'Dos', href: 'b.xhtml' }
    ])).toEqual([
      { clave: '0', label: 'Uno', href: 'a.xhtml', nivel: 0 },
      { clave: '1', label: 'Dos', href: 'b.xhtml', nivel: 0 }
    ]);
  });

  // El defecto original: un libro con partes mostraba solo las partes, y sus
  // capítulos no se podían alcanzar desde el riel.
  it('saca a la superficie los capítulos anidados, en orden de lectura', () => {
    const plano = aplanarIndice([
      {
        label: 'Primera parte',
        href: 'p1.xhtml',
        subitems: [
          { label: 'Capítulo 1', href: 'c1.xhtml' },
          { label: 'Capítulo 2', href: 'c2.xhtml' }
        ]
      },
      { label: 'Segunda parte', href: 'p2.xhtml', subitems: [{ label: 'Capítulo 3', href: 'c3.xhtml' }] }
    ]);

    expect(plano.map((i) => i.label)).toEqual([
      'Primera parte', 'Capítulo 1', 'Capítulo 2', 'Segunda parte', 'Capítulo 3'
    ]);
    expect(plano.map((i) => i.nivel)).toEqual([0, 1, 1, 0, 1]);
  });

  // La otra mitad del defecto: `href` como clave de un `{#each}` reventaba la
  // lista, porque el encabezado de una parte y su primer capítulo suelen
  // apuntar al mismo fichero.
  it('da claves únicas aunque dos entradas compartan el href', () => {
    const plano = aplanarIndice([
      { label: 'Parte I', href: 'mismo.xhtml', subitems: [{ label: 'Capítulo 1', href: 'mismo.xhtml' }] }
    ]);

    expect(plano).toHaveLength(2);
    expect(new Set(plano.map((i) => i.clave)).size).toBe(2);
  });

  it('salta el nodo sin destino pero recorre sus hijos', () => {
    const plano = aplanarIndice([
      { label: 'Parte sin enlace', subitems: [{ label: 'Capítulo 1', href: 'c1.xhtml' }] }
    ]);

    expect(plano.map((i) => i.label)).toEqual(['Capítulo 1']);
    // Nivel 1 y no 0: la sangría refleja el libro, no cuántos renglones
    // sobrevivieron al filtro.
    expect(plano[0].nivel).toBe(1);
  });

  it('aguanta un índice ausente, vacío o con nodos incompletos', () => {
    expect(aplanarIndice(null)).toEqual([]);
    expect(aplanarIndice(undefined)).toEqual([]);
    expect(aplanarIndice([])).toEqual([]);
    expect(aplanarIndice([{ label: 'Sin href' }, { href: 'sin-label.xhtml' }])).toEqual([]);
    expect(aplanarIndice([{ label: 'Con hijos nulos', href: 'a.xhtml', subitems: null }]))
      .toHaveLength(1);
  });

  it('baja más de dos niveles sin perder nada', () => {
    const plano = aplanarIndice([
      {
        label: 'Libro', href: 'l.xhtml',
        subitems: [{
          label: 'Parte', href: 'p.xhtml',
          subitems: [{ label: 'Capítulo', href: 'c.xhtml', subitems: [{ label: 'Sección', href: 's.xhtml' }] }]
        }]
      }
    ]);

    expect(plano.map((i) => i.nivel)).toEqual([0, 1, 2, 3]);
  });
});
