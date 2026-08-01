import { describe, expect, it } from 'vitest';
import { fusionarRrf } from '../../src/lib/server/busqueda/ranking-hibrido';

describe('fusionarRrf', () => {
  it('premia un libro que aparece alto en texto y significado', () => {
    expect(fusionarRrf([10, 20, 30], [20, 30, 40]).map((r) => r.id)).toEqual([20, 30, 10, 40]);
  });

  it('acepta un ranking vacío sin inventar resultados', () => {
    expect(fusionarRrf([], [8, 9]).map((r) => r.id)).toEqual([8, 9]);
  });
});
