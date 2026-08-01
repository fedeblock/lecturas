import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { construirFragmentos, MAX_PALABRAS_SINOPSIS } from '../../src/lib/server/busqueda/fragmentos-semanticos';

const dune = {
  titulo: 'Dune',
  autores: ['Frank Herbert'],
  idioma: 'inglés',
  isbn13: '9780441172719',
  editorial: 'Ace',
  anio: 1965,
  paginas: null,
  sinopsis: null,
  tags: ['ciencia ficción', 'Ecología'],
  generos: ['política', 'Ciencia Ficción'],
  serie: 'Dune',
  serieNumero: '1'
};

function palabras(texto: string) {
  return texto.trim().split(/\s+/).filter(Boolean).length;
}

describe('fragmentos semánticos', () => {
  it('construye los textos completos de identidad, temas y editorial', () => {
    expect(construirFragmentos(dune).slice(0, 3).map((fragmento) => fragmento.texto)).toEqual([
      [
        'Tipo de información: identidad bibliográfica.',
        'Título: Dune.',
        'Autor: Frank Herbert.',
        'Serie: Dune, volumen 1.',
        'Idioma: inglés.'
      ].join('\n'),
      [
        'Tipo de información: temas del libro.',
        'Título: Dune.',
        'Autor: Frank Herbert.',
        'Temas: ciencia ficción, Ecología, política.'
      ].join('\n'),
      [
        'Tipo de información: datos editoriales.',
        'Título: Dune.',
        'Autor: Frank Herbert.',
        'Editorial: Ace.',
        'Año de publicación: 1965.',
        'ISBN-13: 9780441172719.'
      ].join('\n')
    ]);
  });

  it('omite campos que no forman parte del contrato de metadatos', () => {
    const texto = construirFragmentos({
      ...dune,
      editorial: null,
      anio: null,
      isbn13: null,
      paginas: null,
      tags: [],
      generos: [],
      serie: null,
      serieNumero: null
    }).map((fragmento) => fragmento.texto).join('\n');

    expect(texto).not.toMatch(/Calibre|\/|formato|nota|ubicación|valoración/i);
    expect(texto).not.toContain('Editorial: .');
    expect(texto).not.toContain('ISBN-13: .');
  });

  it('no duplica el punto de una serie al añadir el volumen', () => {
    const [identidad] = construirFragmentos({ ...dune, serie: 'Dune.', serieNumero: '1' });

    expect(identidad.texto).toContain('Serie: Dune, volumen 1.');
  });

  it('deduplica temas con una normalización independiente del locale del host', () => {
    const original = String.prototype.toLocaleLowerCase;
    String.prototype.toLocaleLowerCase = () => { throw new Error('locale del host no disponible'); };
    try {
      const fragmentos = construirFragmentos({ ...dune, tags: ['Istanbul'], generos: ['istanbul'] });

      expect(fragmentos.find((fragmento) => fragmento.tipo === 'temas')?.texto).toContain('Temas: Istanbul.');
    } finally {
      String.prototype.toLocaleLowerCase = original;
    }
  });

  it('calcula una huella SHA-256 reproducible de los campos del fragmento', () => {
    const [primero] = construirFragmentos(dune);
    const [repetido] = construirFragmentos(dune);
    const esperado = createHash('sha256')
      .update(`${primero.tipo}\0${primero.indice}\0${primero.idioma}\0${primero.texto}`)
      .digest('hex');

    expect(primero.huella).toBe(esperado);
    expect(repetido.huella).toBe(primero.huella);
  });

  it('mantiene una sinopsis de 320 palabras en un solo fragmento', () => {
    const fragmentos = construirFragmentos({ ...dune, sinopsis: Array.from({ length: 320 }, (_, i) => `palabra${i + 1}`).join(' ') })
      .filter((fragmento) => fragmento.tipo === 'sinopsis');

    expect(fragmentos).toHaveLength(1);
    expect(palabras(fragmentos[0].texto.split('\n').at(-1)!.replace(/^Sinopsis: /, ''))).toBe(MAX_PALABRAS_SINOPSIS);
  });

  it('termina el cuerpo narrativo de la sinopsis con un punto sin duplicarlo', () => {
    const [fragmento] = construirFragmentos({ ...dune, sinopsis: 'Arrakis es un planeta desértico' })
      .filter((candidato) => candidato.tipo === 'sinopsis');

    expect(fragmento.texto.split('\n').at(-1)).toBe('Sinopsis: Arrakis es un planeta desértico.');
  });

  it('separa 321 palabras distribuidas en párrafos en dos fragmentos', () => {
    const sinopsis = [
      Array.from({ length: 160 }, (_, i) => `primera${i + 1}`).join(' '),
      Array.from({ length: 161 }, (_, i) => `segunda${i + 1}`).join(' ')
    ].join('\n\n');
    const fragmentos = construirFragmentos({ ...dune, sinopsis }).filter((fragmento) => fragmento.tipo === 'sinopsis');

    expect(fragmentos).toHaveLength(2);
  });

  it('divide por palabras únicamente una frase que supera el límite', () => {
    const sinopsis = Array.from({ length: 321 }, (_, i) => `larga${i + 1}`).join(' ') + '.';
    const fragmentos = construirFragmentos({ ...dune, sinopsis }).filter((fragmento) => fragmento.tipo === 'sinopsis');

    expect(fragmentos).toHaveLength(2);
    expect(fragmentos.every((fragmento) => palabras(fragmento.texto.split('\n').at(-1)!.replace(/^Sinopsis: /, '')) <= MAX_PALABRAS_SINOPSIS)).toBe(true);
  });

  it('etiqueta, numera y limita el solapamiento de las sinopsis', () => {
    const sinopsis = Array.from({ length: 7 }, (_, i) =>
      Array.from({ length: 70 }, (_, j) => `p${i + 1}_${j + 1}`).join(' ') + '.'
    ).join(' ');
    const fragmentos = construirFragmentos({ ...dune, sinopsis }).filter((fragmento) => fragmento.tipo === 'sinopsis');

    expect(fragmentos.map((fragmento) => fragmento.indice)).toEqual([0, 1]);
    for (const fragmento of fragmentos) {
      expect(fragmento.texto).toContain('Tipo de información: sinopsis del libro.');
      expect(fragmento.texto).toContain('Título: Dune.');
      expect(fragmento.texto).toContain('Autor: Frank Herbert.');
    }
    const cuerpos = fragmentos.map((fragmento) => fragmento.texto.split('\n').at(-1)!.replace(/^Sinopsis: /, '').split(/\s+/));
    const solapamiento = cuerpos[0].filter((palabra) => cuerpos[1].includes(palabra)).length;
    expect(solapamiento).toBeLessThanOrEqual(40);
  });

  it('descarta el solapamiento si sumarlo a la siguiente frase superaría el límite', () => {
    const sinopsis = [
      `Corta ${Array.from({ length: 20 }, (_, i) => `corta${i + 1}`).join(' ')}.`,
      `Máxima ${Array.from({ length: 319 }, (_, i) => `maxima${i + 1}`).join(' ')}.`
    ].join(' ');
    const fragmentos = construirFragmentos({ ...dune, sinopsis }).filter((fragmento) => fragmento.tipo === 'sinopsis');

    expect(fragmentos).toHaveLength(2);
    expect(palabras(fragmentos[1].texto.split('\n').at(-1)!.replace(/^Sinopsis: /, ''))).toBe(320);
  });
});
