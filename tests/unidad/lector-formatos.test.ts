import { describe, it, expect } from 'vitest';
import { formatoParaLeer, esLegible } from '../../src/lib/lector/formatos';

describe('formatoParaLeer', () => {
  // `ejemplar.formatos` ya viene ordenado por `ordenarFormatos`, que corre al
  // leer Calibre. Elegir "el primero legible" es por eso determinista, y tiene
  // que serlo: la posición de lectura se guarda por formato, así que si la
  // elección cambiara sola el libro se abriría en otro sitio sin motivo.
  it('respeta el orden en que vienen los formatos', () => {
    expect(formatoParaLeer([
      { formato: 'EPUB', bytes: 100 },
      { formato: 'MOBI', bytes: 200 }
    ])?.formato).toBe('EPUB');

    expect(formatoParaLeer([
      { formato: 'MOBI', bytes: 200 },
      { formato: 'EPUB', bytes: 100 }
    ])?.formato).toBe('MOBI');
  });

  it('saltea el PDF y elige el siguiente legible', () => {
    expect(formatoParaLeer([
      { formato: 'PDF', bytes: 9000 },
      { formato: 'EPUB', bytes: 100 }
    ])?.formato).toBe('EPUB');
  });

  it('no ofrece lector cuando lo único que hay es PDF', () => {
    expect(formatoParaLeer([{ formato: 'PDF', bytes: 9000 }])).toBeNull();
  });

  it('devuelve el tamaño junto al formato, que es lo que muestra la ficha', () => {
    expect(formatoParaLeer([{ formato: 'EPUB', bytes: 461373 }]))
      .toEqual({ formato: 'EPUB', bytes: 461373 });
  });

  // Una biblioteca real puede tener muchos FB2. `PREFERENCIA` en leer-metadata.ts no lo
  // nombra, así que ordena al final — pero legible es.
  it('acepta FB2 aunque quede último en el orden', () => {
    expect(formatoParaLeer([{ formato: 'FB2', bytes: 700 }])?.formato).toBe('FB2');
  });

  it('no se pierde por mayúsculas o minúsculas', () => {
    expect(formatoParaLeer([{ formato: 'epub', bytes: 1 }])?.formato).toBe('epub');
  });

  it('sin formatos, no hay nada que leer', () => {
    expect(formatoParaLeer([])).toBeNull();
    expect(formatoParaLeer(null)).toBeNull();
  });

  // AZW3 lo abriría el mismo backend que MOBI, pero la biblioteca no tiene
  // ninguno con el que probarlo y el alcance acordado son tres formatos.
  it('deja fuera AZW3, que no está en el alcance', () => {
    expect(esLegible('AZW3')).toBe(false);
    expect(esLegible('EPUB')).toBe(true);
  });
});
