import { describe, expect, it } from 'vitest';
import { consultarFuentesPorIsbn } from '../../src/lib/server/enriquecimiento/fuentes';

describe('consultarFuentesPorIsbn', () => {
  it('conserva una respuesta útil aunque otra fuente falle', async () => {
    const resultado = await consultarFuentesPorIsbn('9788499180304', {
      bne: async () => { throw new Error('temporal'); },
      google: async () => ({ proveedor: 'google-books', claveExterna: 'g', propuesta: { titulo: 'Libro' }, portadaUrl: null }),
      wikidata: async () => null
    });
    expect(resultado).toEqual([{ proveedor: 'google-books', claveExterna: 'g', propuesta: { titulo: 'Libro' }, portadaUrl: null }]);
  });
});
