import { describe, it, expect } from 'vitest';

/**
 * El reparto por mayor resto, tal como lo hace `DesglosePuntuaciones`.
 *
 * Se prueba la ARITMÉTICA y no el componente: lo que puede salir mal acá es
 * que cinco cifras a la vista no sumen cien, y eso es una cuenta.
 */
function porcentajes(distribucion: number[]): number[] {
  const total = distribucion.reduce((a, n) => a + n, 0);
  if (total === 0) return [];
  const exactos = distribucion.map((n) => (n / total) * 100);
  const pct = exactos.map(Math.floor);
  const sobran = 100 - pct.reduce((a, n) => a + n, 0);
  [...exactos.keys()]
    .sort((a, b) => (exactos[b] - pct[b]) - (exactos[a] - pct[a]))
    .slice(0, sobran)
    .forEach((i) => (pct[i] += 1));
  return pct;
}

describe('desglose de puntuaciones', () => {
  /**
   * Las tres distribuciones son REALES, pedidas a Goodreads el 31/07/2026 para
   * «2001: Una odisea espacial», «1Q84. Libro 3» y «Nada». Con redondeo simple,
   * la primera suma 101.
   */
  const REALES = [
    [4408, 10915, 53608, 124199, 149392],
    [829, 3235, 11054, 17983, 16193],
    [984, 2908, 10458, 17191, 12293]
  ];

  it('suman 100 exacto con distribuciones reales', () => {
    for (const d of REALES) {
      expect(porcentajes(d).reduce((a, n) => a + n, 0), `dist ${d}`).toBe(100);
    }
  });

  /**
   * Con las tiradas grandes de un libro popular el redondeo simple suele caer en
   * 100 por suerte —las tres distribuciones reales de arriba lo hacen, y por eso
   * esta prueba NO las usa—. Donde falla es en los pocos votos, que es
   * exactamente el caso de la mayoría de los libros de esta biblioteca.
   */
  it('el redondeo simple no lo garantiza, que es la razón de existir del reparto', () => {
    const ingenuo = (d: number[]) => {
      const t = d.reduce((a, n) => a + n, 0);
      return d.map((n) => Math.round((n / t) * 100)).reduce((a, n) => a + n, 0);
    };
    expect(ingenuo([1, 1, 1, 1, 2])).toBe(101);
    expect(ingenuo([1, 2, 2, 2, 2])).toBe(99);
    expect(ingenuo([2, 3, 3, 3, 3])).toBe(98);

    // Y el reparto los arregla los tres.
    for (const d of [[1, 1, 1, 1, 2], [1, 2, 2, 2, 2], [2, 3, 3, 3, 3]]) {
      expect(porcentajes(d).reduce((a, n) => a + n, 0), `dist ${d}`).toBe(100);
    }
  });

  it('no se aleja del valor exacto más de un punto', () => {
    for (const d of REALES) {
      const total = d.reduce((a, n) => a + n, 0);
      porcentajes(d).forEach((p, i) => {
        expect(Math.abs(p - (d[i] / total) * 100)).toBeLessThan(1);
      });
    }
  });

  it('una distribución vacía no dibuja nada, en vez de dividir por cero', () => {
    expect(porcentajes([0, 0, 0, 0, 0])).toEqual([]);
  });

  it('todo en una estrella da 100 en esa y 0 en el resto', () => {
    expect(porcentajes([7, 0, 0, 0, 0])).toEqual([100, 0, 0, 0, 0]);
  });
});
