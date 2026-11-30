import { describe, it, expect } from 'vitest';
import { formatearTamano } from '../../src/lib/tamano';

describe('formatearTamano', () => {
  it('usa KB por debajo del mega, sin decimales', () => {
    expect(formatearTamano(239899)).toBe('234 KB');
    expect(formatearTamano(1024)).toBe('1 KB');
  });

  it('usa MB con una decimal a partir del mega', () => {
    expect(formatearTamano(1572864)).toBe('1,5 MB');
    expect(formatearTamano(499106)).toBe('487 KB');
  });

  it('usa la coma decimal, no el punto', () => {
    expect(formatearTamano(2621440)).toBe('2,5 MB');
  });

  it('muestra bytes por debajo del kilo', () => {
    expect(formatearTamano(512)).toBe('512 B');
  });

  // Una biblioteca real tiene un EPUB con uncompressed_size = 0, y las filas
  // migradas desde la columna de texto vieja llegan sin tamaño hasta el primer
  // sync. Ninguno de los dos debe pintarse como "0 B".
  it('trata el cero y el nulo como tamaño desconocido', () => {
    expect(formatearTamano(0)).toBeNull();
    expect(formatearTamano(null)).toBeNull();
  });
});
