import { describe, expect, it } from 'vitest';
import { buscarOpenLibraryPorIsbn } from '../../src/lib/server/enriquecimiento/open-library';

describe('buscarOpenLibraryPorIsbn', () => {
  it('normaliza una edición de Open Library a la entrada común del catálogo', async () => {
    const resultado = await buscarOpenLibraryPorIsbn('9788499180304', async () => new Response(JSON.stringify({
      'ISBN:9788499180304': {
        title: 'El libro del cementerio',
        authors: [{ name: 'Neil Gaiman' }],
        publishers: [{ name: 'Roca Editorial' }],
        publish_date: '2010',
        number_of_pages: 288,
        identifiers: { isbn_13: ['9788499180304'] },
        languages: [{ key: '/languages/spa' }],
        excerpts: [{ text: 'Una historia sobre un niño criado por fantasmas.' }],
        cover: { large: 'https://covers.openlibrary.org/b/id/12345-L.jpg' }
      }
    })));

    expect(resultado).toEqual({
      libro: {
        titulo: 'El libro del cementerio',
        autores: ['Neil Gaiman'],
        idioma: 'spa',
        isbn: '9788499180304',
        editorial: 'Roca Editorial',
        anio: 2010,
        paginas: 288,
        sinopsis: 'Una historia sobre un niño criado por fantasmas.',
        fuente: 'open-library'
      },
      portadaUrl: 'https://covers.openlibrary.org/b/id/12345-L.jpg'
    });
  });

  it('devuelve null para un ISBN con checksum inválido sin consultar el proveedor', async () => {
    let llamadas = 0;

    const resultado = await buscarOpenLibraryPorIsbn('9788499180305', async () => {
      llamadas++;
      return new Response('{}');
    });

    expect(resultado).toBeNull();
    expect(llamadas).toBe(0);
  });

  it('devuelve null cuando Open Library no tiene una edición con título', async () => {
    const resultado = await buscarOpenLibraryPorIsbn('9788499180304', async () => new Response(JSON.stringify({
      'ISBN:9788499180304': { authors: [{ name: 'Neil Gaiman' }] }
    })));

    expect(resultado).toBeNull();
  });
});
