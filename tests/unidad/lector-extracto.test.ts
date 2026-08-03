import { describe, it, expect } from 'vitest';
import { cortar, citar, citaConProcedencia } from '../../src/lib/lector/extracto';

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

describe('citaConProcedencia', () => {
  it('escribe la cita como se cita: texto, obra y capítulo', () => {
    expect(citaConProcedencia({
      extracto: 'conoció su modo de pensar',
      titulo: 'Odisea',
      autores: 'Homero',
      capitulo: 'Canto I · Proemio'
    })).toBe('«conoció su modo de pensar» — Odisea, Homero · Canto I · Proemio');
  });

  it('la nota propia va debajo, separada: no es del libro', () => {
    const salida = citaConProcedencia({
      extracto: 'la especia debe fluir',
      titulo: 'Dune',
      autores: 'Frank Herbert',
      capitulo: 'Arrakis',
      nota: 'ojo con esto'
    });
    expect(salida).toBe('«la especia debe fluir» — Dune, Frank Herbert · Arrakis\n\nojo con esto');
  });

  /*
    Media biblioteca son EPUB sin autor declarado o sin índice. Una coma o un
    punto medio sueltos delatarían el hueco, que es peor que no decirlo.
  */
  it('sin autor no deja la coma colgando', () => {
    expect(citaConProcedencia({ extracto: 'algo', titulo: 'Odisea', capitulo: 'Canto I' }))
      .toBe('«algo» — Odisea · Canto I');
  });

  it('sin capítulo no deja el punto medio colgando', () => {
    expect(citaConProcedencia({ extracto: 'algo', titulo: 'Odisea', autores: 'Homero' }))
      .toBe('«algo» — Odisea, Homero');
  });

  it('sin capítulo ni autor queda la obra a secas', () => {
    expect(citaConProcedencia({ extracto: 'algo', titulo: 'Odisea', autores: null, capitulo: null }))
      .toBe('«algo» — Odisea');
  });

  // Un marcapáginas viejo —de antes de que se guardara el arranque de la
  // página— no tiene nada que entrecomillar, y unas comillas vacías serían
  // basura en el portapapeles.
  it('sin extracto copia solo la procedencia, sin comillas vacías', () => {
    expect(citaConProcedencia({ extracto: '', titulo: 'Odisea', capitulo: 'Canto I' }))
      .toBe('Odisea · Canto I');
  });
});
