import { describe, expect, it } from 'vitest';
import { buscarMetadatosPorIsbn } from '../../src/lib/server/enriquecimiento/buscar';
import { resultadoDeConfirmacion } from '../../src/lib/server/enriquecimiento/confirmacion';
import { buscarGoogleBooksEscaneoPorIsbn } from '../../src/lib/server/enriquecimiento/google-books';
import { buscarInventairePorIsbn } from '../../src/lib/server/enriquecimiento/inventaire';
import { buscarOpenLibraryPorIsbn } from '../../src/lib/server/enriquecimiento/open-library';
import type { ResultadoEnriquecimiento } from '../../src/lib/server/enriquecimiento/tipos';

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

describe('buscarGoogleBooksEscaneoPorIsbn', () => {
  const volumen = (info: Record<string, unknown>) =>
    new Response(JSON.stringify({ items: [{ id: 'vol-1', volumeInfo: info }] }));

  it('convierte un volumen de Google al contrato de ingreso del catálogo', async () => {
    const resultado = await buscarGoogleBooksEscaneoPorIsbn('9788499180304', async () => volumen({
      title: 'El libro del cementerio',
      authors: ['Neil Gaiman'],
      publisher: 'Roca Editorial',
      publishedDate: '2010-05-01',
      language: 'es',
      pageCount: 288,
      description: 'Una historia sobre un niño criado por fantasmas.',
      categories: ['Juvenil'],
      imageLinks: { thumbnail: 'http://books.google.com/books/content?id=vol-1&img=1' }
    }), '');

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
        // Sin `tags`, y el `categories` de arriba está a propósito: `toEqual` es
        // exacto, así que esto comprueba que las categorías se DESCARTAN. El
        // escaneo pasa por `resultadoDeConfirmacion`, que no reconstruye ese
        // campo; las categorías de Google viven en la cadena de propuestas.
        fuente: 'google-books'
      },
      portadaUrl: 'https://books.google.com/books/content?id=vol-1&img=1'
    });
  });

  // `confirmacion.ts` rechaza el resultado entero si el idioma no son tres
  // letras minúsculas. Google devuelve dos. Sin traducir, el libro se vería en
  // la pantalla de confirmación y al confirmar desaparecería sin explicación.
  /**
   * Ni inventa español ni colapsa lo que sí sabe.
   *
   * El mapa que había cubría seis idiomas y mandaba a `spa` todo lo demás,
   * incluidos códigos de tres letras válidos. Como `resolver` empareja
   * ediciones por (título, autor, IDIOMA), decir `spa` de un libro neerlandés
   * lo funde con la edición española del mismo título y hace que `altaLibro`
   * descarte el ISBN escaneado.
   */
  it('traduce el idioma y declara «und» en vez de inventar español', async () => {
    const idiomaDe = async (language?: string) => (await buscarGoogleBooksEscaneoPorIsbn(
      '9788499180304',
      async () => volumen({ title: 'T', ...(language ? { language } : {}) }),
      ''
    ))!.libro.idioma;

    expect(await idiomaDe('de')).toBe('deu');
    expect(await idiomaDe('nl')).toBe('nld');
    expect(await idiomaDe('ja')).toBe('jpn');
    // Un código de tres letras pasa tal cual, igual que en Open Library.
    expect(await idiomaDe('nld')).toBe('nld');
    // Lo que no se sabe se dice.
    expect(await idiomaDe('zz')).toBe('und');
    expect(await idiomaDe()).toBe('und');

    for (const codigo of ['de', 'nl', 'ja', 'nld', 'zz', undefined]) {
      const idioma = await idiomaDe(codigo);
      expect(/^[a-z]{3}$/.test(idioma), `${codigo} -> ${idioma}`).toBe(true);
    }
  });

  it('descarta una portada de un host que el catálogo no descarga', async () => {
    const resultado = await buscarGoogleBooksEscaneoPorIsbn('9788499180304', async () => volumen({
      title: 'Con portada ajena',
      imageLinks: { thumbnail: 'https://cdn.ajeno.test/portada.jpg' }
    }), '');

    expect(resultado?.libro.titulo).toBe('Con portada ajena');
    expect(resultado?.portadaUrl).toBeNull();
  });

  /**
   * `resultadoDeConfirmacion` devuelve `null` para una sinopsis de más de 2000
   * caracteres. Las de Google pasan de ahí con normalidad, así que sin acotarla
   * el mismo libro tendría sinopsis por la cola y no la tendría por el escaneo.
   */
  it('acota la sinopsis a lo que la confirmación sabe devolver', async () => {
    const larga = 'x'.repeat(3_000);
    const resultado = await buscarGoogleBooksEscaneoPorIsbn('9788499180304',
      async () => volumen({ title: 'Con sinopsis larga', language: 'es', description: larga }), '');

    expect(resultado?.libro.sinopsis).toHaveLength(2_000);
    expect(resultadoDeConfirmacion(JSON.stringify(resultado), '9788499180304')?.libro.sinopsis)
      .toHaveLength(2_000);
  });

  it('devuelve null sin salir a la red si el ISBN no es válido', async () => {
    let llamadas = 0;
    const resultado = await buscarGoogleBooksEscaneoPorIsbn('9788499180305', async () => {
      llamadas++;
      return new Response('{}');
    }, '');

    expect(resultado).toBeNull();
    expect(llamadas).toBe(0);
  });

  it('devuelve null cuando Google no tiene un volumen con título', async () => {
    const sinItems = await buscarGoogleBooksEscaneoPorIsbn('9788499180304',
      async () => new Response(JSON.stringify({})), '');
    const sinTitulo = await buscarGoogleBooksEscaneoPorIsbn('9788499180304',
      async () => volumen({ authors: ['Nadie'] }), '');

    expect(sinItems).toBeNull();
    expect(sinTitulo).toBeNull();
  });

  // La clave es opcional y no puede acabar en el navegador ni en un log: lo
  // único que se comprueba acá es que, cuando está, viaja en la URL de Google.
  it('usa la clave configurada cuando la hay', async () => {
    const urls: string[] = [];
    const pedir = async (entrada: string | URL) => {
      urls.push(String(entrada));
      return volumen({ title: 'T' });
    };

    await buscarGoogleBooksEscaneoPorIsbn('9788499180304', pedir, 'clave-de-prueba');
    await buscarGoogleBooksEscaneoPorIsbn('9788499180304', pedir, '');

    expect(urls[0]).toContain('key=clave-de-prueba');
    expect(urls[1]).not.toContain('key=');
  });
});

describe('buscarMetadatosPorIsbn', () => {
  /** Una ficha cualquiera atribuida a la fuente que se le diga. */
  const ficha = (fuente: string): ResultadoEnriquecimiento => ({
    libro: {
      titulo: 'Dune', autores: [], idioma: 'eng', isbn: '9780441172719',
      editorial: null, anio: null, paginas: null, sinopsis: null, fuente
    },
    portadaUrl: null
  });

  /**
   * Los CUATRO proveedores, siempre. Con la cascada de cuatro, dejar uno sin
   * inyectar hace que la prueba salga a internet de verdad.
   */
  function cascada(respuestas: Partial<Record<
    'openLibrary' | 'inventaire' | 'googleBooks' | 'goodreads',
    () => Promise<ResultadoEnriquecimiento | null>
  >>, consultados: string[] = []) {
    const nombres = ['openLibrary', 'inventaire', 'googleBooks', 'goodreads'] as const;
    return Object.fromEntries(nombres.map((nombre) => [nombre, async () => {
      consultados.push(nombre);
      return (await respuestas[nombre]?.()) ?? null;
    }]));
  }

  it('recurre a Inventaire cuando Open Library no encuentra una edición', async () => {
    const resultado = await buscarMetadatosPorIsbn('9780441172719', cascada({
      inventaire: async () => ficha('inventaire')
    }));

    expect(resultado?.libro.fuente).toBe('inventaire');
  });

  it('conserva el resultado de Open Library sin consultar a los demás', async () => {
    const consultados: string[] = [];
    const resultado = await buscarMetadatosPorIsbn('9780441172719', cascada({
      openLibrary: async () => ficha('open-library')
    }, consultados));

    expect(resultado?.libro.fuente).toBe('open-library');
    expect(consultados).toEqual(['openLibrary']);
  });

  // El orden es el del diseño: Google va DESPUÉS de Inventaire y ANTES de
  // Goodreads, que es el último recurso porque es del que menos datos salen.
  it('llega a Google Books solo tras Open Library e Inventaire', async () => {
    const consultados: string[] = [];
    const resultado = await buscarMetadatosPorIsbn('9780441172719', cascada({
      googleBooks: async () => ficha('google-books')
    }, consultados));

    expect(resultado?.libro.fuente).toBe('google-books');
    expect(consultados).toEqual(['openLibrary', 'inventaire', 'googleBooks']);
  });

  it('llega a Goodreads solo cuando ninguna de las tres anteriores contesta', async () => {
    const consultados: string[] = [];
    const resultado = await buscarMetadatosPorIsbn('9780441172719', cascada({
      goodreads: async () => ficha('goodreads')
    }, consultados));

    expect(resultado?.libro.fuente).toBe('goodreads');
    expect(consultados).toEqual(['openLibrary', 'inventaire', 'googleBooks', 'goodreads']);
  });

  it('una fuente que se cae no impide consultar las siguientes', async () => {
    const consultados: string[] = [];
    const resultado = await buscarMetadatosPorIsbn('9780441172719', cascada({
      openLibrary: async () => { throw new Error('DNS'); },
      inventaire: async () => { throw new Error('HTTP 503'); },
      googleBooks: async () => { throw new Error('cuota agotada'); },
      goodreads: async () => ficha('goodreads')
    }, consultados));

    expect(resultado?.libro.fuente).toBe('goodreads');
    expect(consultados).toHaveLength(4);
  });

  it('devuelve null cuando ninguna fuente encuentra la ficha', async () => {
    const consultados: string[] = [];
    const resultado = await buscarMetadatosPorIsbn('9780441172719', cascada({
      goodreads: async () => { throw new Error('Cloudflare'); }
    }, consultados));

    expect(resultado).toBeNull();
    expect(consultados).toHaveLength(4);
  });

  /**
   * El presupuesto global, con un reloj de mentira: probarlo esperando de
   * verdad costaría medio minuto por caso.
   */
  describe('presupuesto de tiempo', () => {
    /** Un reloj que arranca en cero y solo avanza cuando se le dice. */
    function relojFalso() {
      let instante = 0;
      return { ahora: () => instante, avanzar: (ms: number) => { instante += ms; } };
    }

    it('deja de consultar fuentes cuando el presupuesto se agota a mitad de camino', async () => {
      const reloj = relojFalso();
      const consultados: string[] = [];
      const resultado = await buscarMetadatosPorIsbn('9780441172719', {
        ...cascada({
          inventaire: async () => { reloj.avanzar(30_000); return null; }
        }, consultados),
        ahora: reloj.ahora
      });

      // Ni Google ni Goodreads llegan a preguntarse, y el llamador ve lo mismo
      // que si ninguna fuente lo conociera.
      expect(consultados).toEqual(['openLibrary', 'inventaire']);
      expect(resultado).toBeNull();
    });

    it('no estorba a un proveedor que contesta dentro del presupuesto', async () => {
      const reloj = relojFalso();
      const consultados: string[] = [];
      const resultado = await buscarMetadatosPorIsbn('9780441172719', {
        ...cascada({
          openLibrary: async () => { reloj.avanzar(9_000); return null; },
          inventaire: async () => { reloj.avanzar(9_000); return ficha('inventaire'); }
        }, consultados),
        ahora: reloj.ahora
      });

      expect(resultado?.libro.fuente).toBe('inventaire');
      expect(consultados).toEqual(['openLibrary', 'inventaire']);
    });

    // Rendirse sin preguntarle a nadie sería peor que preguntar una vez.
    it('consulta a la primera fuente aunque el presupuesto ya esté agotado', async () => {
      const consultados: string[] = [];
      // El reloj salta justo después de que se fije la fecha límite, así que
      // cualquier comprobación posterior la vería vencida. Open Library
      // contesta igual porque a la primera fuente no se la comprueba.
      const resultado = await buscarMetadatosPorIsbn('9780441172719', {
        ...cascada({ openLibrary: async () => ficha('open-library') }, consultados),
        ahora: (() => {
          let primera = true;
          return () => { if (primera) { primera = false; return 0; } return 1_000_000; };
        })()
      });

      expect(resultado?.libro.fuente).toBe('open-library');
      expect(consultados).toEqual(['openLibrary']);
    });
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
