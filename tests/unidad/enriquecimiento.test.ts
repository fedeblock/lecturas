import { describe, expect, it } from 'vitest';
import { buscarMetadatosPorIsbn } from '../../src/lib/server/enriquecimiento/buscar';
import { resultadoDeConfirmacion } from '../../src/lib/server/enriquecimiento/confirmacion';
import { buscarInventairePorIsbn } from '../../src/lib/server/enriquecimiento/inventaire';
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

describe('buscarInventairePorIsbn', () => {
  it('normaliza una edición pública de Inventaire', async () => {
    const resultado = await buscarInventairePorIsbn('9780441172719', async () => new Response(JSON.stringify({
      entities: {
        'inv:edicion': {
          type: 'edition',
          labels: { fromclaims: 'Dune' },
          claims: {
            'wdt:P1476': ['Dune'],
            'wdt:P407': ['wd:Q1860'],
            'wdt:P577': ['1990-09-01'],
            'wdt:P1104': [412]
          },
          image: { url: '/img/entities/portada-dune' }
        }
      },
      redirects: { 'isbn:9780441172719': 'inv:edicion' }
    })));

    expect(resultado).toEqual({
      libro: {
        titulo: 'Dune',
        autores: [],
        idioma: 'eng',
        isbn: '9780441172719',
        editorial: null,
        anio: 1990,
        paginas: 412,
        sinopsis: null,
        fuente: 'inventaire'
      },
      portadaUrl: 'https://inventaire.io/img/entities/portada-dune'
    });
  });

  it('descarta una respuesta sin edición titulada', async () => {
    const resultado = await buscarInventairePorIsbn('9780441172719', async () => new Response(JSON.stringify({
      entities: {}, redirects: {}
    })));

    expect(resultado).toBeNull();
  });
});

describe('buscarMetadatosPorIsbn', () => {
  it('recurre a Inventaire cuando Open Library no encuentra una edición', async () => {
    const resultado = await buscarMetadatosPorIsbn('9780441172719', {
      openLibrary: async () => null,
      inventaire: async () => ({
        libro: {
          titulo: 'Dune', autores: [], idioma: 'eng', isbn: '9780441172719',
          editorial: null, anio: 1990, paginas: null, sinopsis: null, fuente: 'inventaire'
        },
        portadaUrl: null
      })
    });

    expect(resultado?.libro.fuente).toBe('inventaire');
  });

  it('conserva el resultado de Open Library sin consultar el fallback', async () => {
    let inventaireConsultado = false;
    const resultado = await buscarMetadatosPorIsbn('9780441172719', {
      openLibrary: async () => ({
        libro: {
          titulo: 'Dune', autores: [], idioma: 'eng', isbn: '9780441172719',
          editorial: null, anio: null, paginas: null, sinopsis: null, fuente: 'open-library'
        },
        portadaUrl: null
      }),
      inventaire: async () => {
        inventaireConsultado = true;
        return null;
      }
    });

    expect(resultado?.libro.fuente).toBe('open-library');
    expect(inventaireConsultado).toBe(false);
  });
});

describe('resultadoDeConfirmacion', () => {
  it('recupera los metadatos previsualizados para confirmar sin una segunda consulta', () => {
    const resultado = resultadoDeConfirmacion(JSON.stringify({
      libro: {
        titulo: 'Dune', autores: ['Frank Herbert'], idioma: 'eng', isbn: '9780441172719',
        editorial: 'Ace', anio: 1990, paginas: 412, sinopsis: null, fuente: 'open-library'
      },
      portadaUrl: 'https://covers.openlibrary.org/b/id/dune.jpg'
    }), '9780441172719');

    expect(resultado?.libro.titulo).toBe('Dune');
    expect(resultado?.portadaUrl).toBe('https://covers.openlibrary.org/b/id/dune.jpg');
  });

  it('rechaza metadatos cuyo ISBN no es el que se escaneó', () => {
    const resultado = resultadoDeConfirmacion(JSON.stringify({
      libro: { titulo: 'Otro', autores: [], idioma: 'spa', isbn: '9788499180304', fuente: 'open-library' }
    }), '9780441172719');

    expect(resultado).toBeNull();
  });
});
