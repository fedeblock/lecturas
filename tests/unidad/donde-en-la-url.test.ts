import { describe, expect, it } from 'vitest';
import { analizarDonde, valorDonde } from '../../src/lib/localizaciones';

describe('dónde buscar, en la URL', () => {
  it('distingue una casa de un sitio, que son series de ids distintas', () => {
    expect(valorDonde({ localizacionId: 3 })).toBe('casa:3');
    expect(valorDonde({ sitioId: 3 })).toBe('sitio:3');
    expect(analizarDonde('casa:3')).toEqual({ localizacionId: 3 });
    expect(analizarDonde('sitio:3')).toEqual({ sitioId: 3 });
  });

  it('el sitio gana si vinieran los dos, porque es el más estrecho', () => {
    expect(valorDonde({ localizacionId: 3, sitioId: 12 })).toBe('sitio:12');
  });

  it('sin filtro, el valor es la cadena vacía', () => {
    expect(valorDonde({})).toBe('');
  });

  it('lo que no entiende no filtra, y no revienta', () => {
    // Es un parámetro de URL: cualquiera puede escribir cualquier cosa ahí.
    for (const basura of [null, undefined, '', 'casa', 'casa:', 'casa:0', 'casa:-1',
      'casa:abc', 'estante:3', '3', 'sitio:1.5', "casa:1'; drop table sitio--"]) {
      expect(analizarDonde(basura)).toEqual({});
    }
  });

  it('va y vuelve', () => {
    for (const donde of [{ localizacionId: 7 }, { sitioId: 41 }]) {
      expect(analizarDonde(valorDonde(donde))).toEqual(donde);
    }
  });
});
