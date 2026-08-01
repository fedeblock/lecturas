import { describe, expect, it } from 'vitest';
import {
  consultarFuentesPorIsbn,
  crearProcesadorFuentes
} from '../../src/lib/server/enriquecimiento/fuentes';

describe('consultarFuentesPorIsbn', () => {
  it('conserva una respuesta útil aunque otra fuente falle', async () => {
    const resultado = await consultarFuentesPorIsbn('9788499180304', {
      bne: async () => { throw new Error('temporal'); },
      google: async () => ({ proveedor: 'google-books', claveExterna: 'g', propuesta: { titulo: 'Libro' }, portadaUrl: null }),
      wikidata: async () => null
    });
    expect(resultado).toEqual([{ proveedor: 'google-books', claveExterna: 'g', propuesta: { titulo: 'Libro' }, portadaUrl: null }]);
  });

  it('recorre todas las ediciones con ISBN mediante cursor keyset', async () => {
    const cursores: number[] = [];
    const enriquecidas: number[] = [];
    const procesar = crearProcesadorFuentes({
      async listarEdicionesConIsbn(despuesDe, limite) {
        cursores.push(despuesDe);
        const restantes = [4, 9, 15].filter((id) => id > despuesDe);
        return restantes.slice(0, limite);
      },
      async enriquecer(edicionId) {
        enriquecidas.push(edicionId);
        return edicionId === 9 ? 2 : 1;
      }
    });

    await expect(procesar({ tamanoPagina: 2 })).resolves.toEqual({
      ediciones: 3,
      propuestas: 4
    });
    expect(cursores).toEqual([0, 9]);
    expect(enriquecidas).toEqual([4, 9, 15]);
  });

  it('rechaza páginas que no avanzan el cursor', async () => {
    const procesar = crearProcesadorFuentes({
      async listarEdicionesConIsbn() { return [2, 2]; },
      async enriquecer() { return 0; }
    });

    await expect(procesar({ tamanoPagina: 2 })).rejects.toThrow(/ordenadas por ID/);
  });
});
