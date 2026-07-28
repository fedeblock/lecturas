import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parsearCsv } from '../../src/lib/server/importacion/csv';
import { proponerMapeo, validarMapeo, aLibroEntrante } from '../../src/lib/server/importacion/mapeo';

const goodreads = readFileSync('tests/fixtures/goodreads.csv', 'utf8');
const leafed = readFileSync('tests/fixtures/leafed.csv', 'utf8');

describe('parsearCsv', () => {
  it('lee cabeceras y filas', () => {
    const { cabeceras, filas } = parsearCsv(goodreads);
    expect(cabeceras).toContain('Title');
    expect(filas).toHaveLength(3);
    expect(filas[0].Title).toBe('Dune');
  });

  it('detecta el punto y coma como delimitador', () => {
    const { cabeceras, filas } = parsearCsv('titulo;autor\nDune;Herbert');
    expect(cabeceras).toEqual(['titulo', 'autor']);
    expect(filas[0].autor).toBe('Herbert');
  });

  it('tolera un BOM al principio', () => {
    const { cabeceras } = parsearCsv('﻿titulo,autor\nDune,Herbert');
    expect(cabeceras[0]).toBe('titulo');
  });

  it('detecta el punto y coma aunque haya comas dentro de comillas', () => {
    const { cabeceras, filas } = parsearCsv(
      'id;"Apellido, Nombre";"Ciudad, Provincia"\n1;"Herbert, Frank";"Rosario, Santa Fe"'
    );
    expect(cabeceras).toEqual(['id', 'Apellido, Nombre', 'Ciudad, Provincia']);
    expect(filas[0]['Apellido, Nombre']).toBe('Herbert, Frank');
  });
});

describe('proponerMapeo', () => {
  it('reconoce las cabeceras de Goodreads', () => {
    const m = proponerMapeo(parsearCsv(goodreads).cabeceras);
    expect(m['Title']).toBe('titulo');
    expect(m['Author']).toBe('autores');
    expect(m['ISBN13']).toBe('isbn');
    expect(m['Publisher']).toBe('editorial');
    expect(m['Number of Pages']).toBe('paginas');
    expect(m['Year Published']).toBe('anio');
    expect(m['My Rating']).toBe('ignorar');
  });

  it('reconoce cabeceras en minúsculas de otras apps', () => {
    const m = proponerMapeo(parsearCsv(leafed).cabeceras);
    expect(m['title']).toBe('titulo');
    expect(m['author']).toBe('autores');
    expect(m['isbn']).toBe('isbn');
  });

  it('marca ignorar lo que no reconoce', () => {
    expect(proponerMapeo(['columna rarísima'])['columna rarísima']).toBe('ignorar');
  });

  it('un export real de Goodreads, con "Year Published" y "Original Publication Year" a la vez, valida a la primera', () => {
    // Cabecera real de una exportación de Goodreads (biblioteca > Export
    // Library): trae ambas columnas de año. Sin el desempate, proponerMapeo
    // mandaría las dos a "anio" y validarMapeo rechazaría el CSV real del
    // usuario antes de que hiciera nada.
    const cabeceras = [
      'Book Id', 'Title', 'Author', 'Author l-f', 'Additional Authors', 'ISBN', 'ISBN13',
      'My Rating', 'Average Rating', 'Publisher', 'Binding', 'Number of Pages',
      'Year Published', 'Original Publication Year', 'Date Read', 'Date Added',
      'Bookshelves', 'Bookshelves with positions', 'Exclusive Shelf', 'My Review',
      'Spoiler', 'Private Notes', 'Read Count', 'Owned Copies'
    ];
    const m = proponerMapeo(cabeceras);

    expect(m['Year Published']).toBe('anio');
    expect(m['Original Publication Year']).toBe('ignorar');
    expect(validarMapeo(m).valido).toBe(true);
  });
});

describe('validarMapeo', () => {
  it('exige título y autores', () => {
    expect(validarMapeo({ a: 'titulo' }).valido).toBe(false);
    expect(validarMapeo({ a: 'titulo', b: 'autores' }).valido).toBe(true);
  });

  it('rechaza dos columnas mapeadas al mismo campo', () => {
    const r = validarMapeo({ a: 'titulo', b: 'titulo', c: 'autores' });
    expect(r.valido).toBe(false);
    expect(r.errores.join(' ')).toContain('titulo');
  });
});

describe('aLibroEntrante', () => {
  it('desenvuelve los ISBN con el formato ="…" de Goodreads', () => {
    const { filas } = parsearCsv(goodreads);
    const m = proponerMapeo(parsearCsv(goodreads).cabeceras);
    expect(aLibroEntrante(filas[0], m)!.isbn).toBe('9780441172719');
  });

  it('deja el ISBN nulo cuando Goodreads exporta ="" ', () => {
    const { filas } = parsearCsv(goodreads);
    const m = proponerMapeo(parsearCsv(goodreads).cabeceras);
    expect(aLibroEntrante(filas[1], m)!.isbn).toBeNull();
  });

  it('convierte año y páginas a número', () => {
    const { filas } = parsearCsv(goodreads);
    const m = proponerMapeo(parsearCsv(goodreads).cabeceras);
    const libro = aLibroEntrante(filas[0], m)!;
    expect(libro.anio).toBe(1990);
    expect(libro.paginas).toBe(412);
  });

  it('separa varios autores', () => {
    const m: Record<string, any> = { titulo: 'titulo', autores: 'autores' };
    const libro = aLibroEntrante({ titulo: 'X', autores: 'A. Uno, B. Dos' }, m)!;
    expect(libro.autores).toEqual(['A. Uno', 'B. Dos']);
  });

  it('devuelve null si falta el título', () => {
    const m: Record<string, any> = { titulo: 'titulo', autores: 'autores' };
    expect(aLibroEntrante({ titulo: '   ', autores: 'A' }, m)).toBeNull();
  });
});
