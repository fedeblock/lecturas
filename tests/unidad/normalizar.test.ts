import { describe, it, expect } from 'vitest';
import {
  normalizarTitulo, tituloSinSubtitulo, normalizarAutor, normalizarIsbn
} from '../../src/lib/server/catalogo/normalizar';

describe('normalizarTitulo', () => {
  it('quita acentos, mayúsculas y puntuación', () => {
    expect(normalizarTitulo('Charlie y la Fábrica de Chocolate'))
      .toBe('charlie y la fabrica de chocolate');
  });

  it('quita el artículo inicial', () => {
    expect(normalizarTitulo('El libro del cementerio')).toBe('libro del cementerio');
    expect(normalizarTitulo('La comédie humaine')).toBe('comedie humaine');
    expect(normalizarTitulo('The Hobbit')).toBe('hobbit');
  });

  it('quita el paréntesis final de edición', () => {
    expect(normalizarTitulo('El Libro Del Cementerio (Spanish Edition)'))
      .toBe('libro del cementerio');
  });

  it('quita el sufijo " by <autor>"', () => {
    expect(normalizarTitulo('Charlie Y La Fábrica De Chocolate by Roald Dahl'))
      .toBe('charlie y la fabrica de chocolate');
  });

  // Los tres casos de duplicado real medidos en la biblioteca de Calibre.
  it('colapsa los duplicados genuinos observados', () => {
    expect(normalizarTitulo('El Libro Del Cementerio (Spanish Edition)'))
      .toBe(normalizarTitulo('El libro del cementerio'));
    expect(normalizarTitulo('Charlie Y La Fábrica De Chocolate by Roald Dahl'))
      .toBe(normalizarTitulo('Charlie y la fábrica de chocolate'));
    expect(normalizarTitulo('Agujeros negros y pequenos/ Dark and Small Holes'))
      .toBe('agujeros negros y pequenos dark and small holes');
  });

  // El caso que motivó exigir igualdad exacta: seis tomos distintos comparten
  // el ISBN 1412175275. Si estos colapsaran, se perderían cinco libros.
  it('NO colapsa tomos distintos de La comédie humaine', () => {
    const a = normalizarTitulo('La comédie humaine Livre 1, Tome 1');
    const b = normalizarTitulo('La comédie humaine Livre 4');
    const c = normalizarTitulo('La comédie humaine Livre 3, Tome 3');
    expect(new Set([a, b, c]).size).toBe(3);
  });

  // Si descartáramos el subtítulo, Dune y Dune: Messiah serían el mismo libro.
  it('NO descarta el subtítulo', () => {
    expect(normalizarTitulo('Dune')).not.toBe(normalizarTitulo('Dune: Messiah'));
  });

  it('NO descarta " by" cuando forma parte del título', () => {
    expect(normalizarTitulo('Stand by Me')).not.toBe(normalizarTitulo('Stand'));
  });
});

describe('tituloSinSubtitulo', () => {
  it('descarta lo que viene después de los dos puntos', () => {
    expect(tituloSinSubtitulo('Dune: Messiah')).toBe('dune');
  });

  it('devuelve el título completo si no hay subtítulo', () => {
    expect(tituloSinSubtitulo('El hobbit')).toBe('hobbit');
  });
});

describe('normalizarAutor', () => {
  it('invierte el formato "Apellido, Nombre"', () => {
    expect(normalizarAutor('Herbert, Frank')).toBe('frank herbert');
  });

  it('deja igual el formato directo y quita acentos', () => {
    expect(normalizarAutor('Gabriel García Márquez')).toBe('gabriel garcia marquez');
  });

  it('normaliza iniciales con punto', () => {
    expect(normalizarAutor('Tolkien, J. R. R.')).toBe('j r r tolkien');
  });
});

describe('normalizarIsbn', () => {
  it('acepta un ISBN-13 válido y lo devuelve sin guiones', () => {
    expect(normalizarIsbn('978-84-9918-030-4')).toBe('9788499180304');
  });

  it('convierte un ISBN-10 válido a ISBN-13', () => {
    // 1412175275 es el ISBN-10 realmente presente en la biblioteca.
    expect(normalizarIsbn('1412175275')).toBe('9781412175272');
  });

  it('acepta la X final de un ISBN-10', () => {
    expect(normalizarIsbn('080442957X')).toBe('9780804429573');
  });

  it('rechaza checksums inválidos', () => {
    expect(normalizarIsbn('9788499180305')).toBeNull();
    expect(normalizarIsbn('1412175276')).toBeNull();
  });

  it('rechaza basura, vacíos y nulos', () => {
    expect(normalizarIsbn(null)).toBeNull();
    expect(normalizarIsbn('')).toBeNull();
    expect(normalizarIsbn('sin isbn')).toBeNull();
    expect(normalizarIsbn('123')).toBeNull();
  });
});
