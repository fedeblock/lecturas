import { describe, it, expect } from 'vitest';
import { cortar, citar } from '../../src/lib/lector/extracto';

describe('cortar', () => {
  it('deja el texto intacto si entra', () => {
    expect(cortar('Corto', 40)).toBe('Corto');
  });

  it('corta en el espacio anterior, no a mitad de palabra', () => {
    // El defecto de la captura: «…La hija de éste lo r».
    const t = 'La hija de éste lo recibió con honores en su casa de Esparta';
    const salida = cortar(t, 22);
    expect(salida.endsWith('…')).toBe(true);
    // Ni una palabra partida: lo anterior a los puntos suspensivos es texto
    // completo del original seguido de un espacio.
    const sinPuntos = salida.slice(0, -1);
    expect(t.startsWith(sinPuntos)).toBe(true);
    expect(t[sinPuntos.length]).toBe(' ');
  });

  it('normaliza los espacios del marcado antes de medir', () => {
    expect(cortar('  uno\n  dos   tres  ', 40)).toBe('uno dos tres');
  });

  it('corta seco cuando el espacio queda demasiado atrás', () => {
    // Una palabra larguísima: devolver tres letras por respetar el espacio
    // sería peor que un corte feo.
    const salida = cortar('Supercalifragilisticoespialidoso y más', 20);
    expect(salida).toBe('Supercalifragilistic…');
  });

  it('no deja un espacio colgando antes de los puntos', () => {
    expect(cortar('uno dos tres cuatro', 8)).toBe('uno dos…');
  });
});

describe('citar', () => {
  it('deja la cita intacta si entra', () => {
    expect(citar('Una frase corta', 60)).toBe('Una frase corta');
  });

  it('guarda el principio Y el final, con «…» en medio', () => {
    const t = 'Cuéntame, Musa, la historia del hombre de muchos senderos, '
      + 'que anduvo errante mucho después de destruir la sagrada Troya';
    const salida = citar(t, 60);

    expect(salida).toContain('… ');
    expect(salida.startsWith('Cuéntame')).toBe(true);
    expect(salida.endsWith('Troya')).toBe(true);
  });

  it('el final es el del original, que es por lo que se subraya', () => {
    const t = 'a'.repeat(10) + ' medio '.repeat(20) + 'el remate';
    expect(citar(t, 40).endsWith('el remate')).toBe(true);
  });

  it('ni el principio ni el final quedan partidos a mitad de palabra', () => {
    const t = 'primera parte de la frase con varias palabras y después la segunda parte final';
    const salida = citar(t, 40);
    const [a, b] = salida.split('… ');
    expect(t.startsWith(a)).toBe(true);
    expect(t.endsWith(b)).toBe(true);
  });
});
