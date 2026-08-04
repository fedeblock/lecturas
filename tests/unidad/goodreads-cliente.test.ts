import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  crearClienteGoodreads, type DatosGoodreads, type IdentidadGoodreads,
  type RespuestaGoodreads
} from '../../src/lib/server/goodreads/cliente';

const AUTOCOMPLETAR = readFileSync('tests/fixtures/goodreads-autocompletar.json', 'utf8');
const GRAPHQL = readFileSync('tests/fixtures/goodreads-graphql.json', 'utf8');
const PAGINA = readFileSync('tests/fixtures/goodreads-pagina.html', 'utf8');

const CLAVES = { apiKey: 'clave-de-prueba', urlGraphql: 'https://graphql.ejemplo/graphql' };

/** Los datos de una respuesta que TIENE que haber salido bien. */
function datosDe<T>(r: RespuestaGoodreads<T>): T {
  if (r.estado !== 'ok') throw new Error(`se esperaba ok, llegó ${r.estado}`);
  return r.datos;
}

describe('autocompletar', () => {
  it('convierte la respuesta a una identidad, con avgRating de texto a número', async () => {
    const cliente = crearClienteGoodreads({
      ...CLAVES, fetchExterno: async () => new Response(AUTOCOMPLETAR)
    });

    expect(await cliente.autocompletar('9788466623414')).toEqual({
      estado: 'ok',
      datos: {
        legacyId: '12134916',
        workId: '2439628',
        tituloDesnudo: 'El libro del día del juicio final',
        autor: 'Connie Willis',
        valoracion: 4.03,
        valoraciones: 66531,
        paginas: 784
      } satisfies IdentidadGoodreads
    });
  });

  it('manda el término en el query y un User-Agent de navegador', async () => {
    let url = '';
    let ua: string | null = null;
    const cliente = crearClienteGoodreads({
      ...CLAVES,
      fetchExterno: async (entrada, init) => {
        url = String(entrada);
        ua = new Headers(init?.headers).get('User-Agent');
        return new Response(AUTOCOMPLETAR);
      }
    });

    await cliente.autocompletar('B009UXLBB0');

    expect(url).toContain('q=B009UXLBB0');
    expect(url).toContain('format=json');
    expect(ua).toMatch(/Mozilla/);
  });

  it('un array vacío es "vacio": Goodreads contestó y no tiene el libro', async () => {
    const cliente = crearClienteGoodreads({
      ...CLAVES, fetchExterno: async () => new Response('[]')
    });
    expect(await cliente.autocompletar('nada')).toEqual({ estado: 'vacio' });
  });

  // La distinción entre estos dos casos y el de arriba es la que decide si se
  // reintenta en una hora o si el libro se da por inexistente siete días.
  it('el 202 vacío con que Cloudflare corta es "fallo", no "vacio"', async () => {
    const cliente = crearClienteGoodreads({
      ...CLAVES, fetchExterno: async () => new Response('', { status: 202 })
    });

    const r = await cliente.autocompletar('9788466623414');
    expect(r.estado).toBe('fallo');
    expect(r.estado === 'fallo' && r.motivo).toMatch(/Cloudflare/);
  });

  it('un error de red es "fallo", y no lanza', async () => {
    const cliente = crearClienteGoodreads({
      ...CLAVES, fetchExterno: async () => { throw new Error('ECONNRESET'); }
    });

    const r = await cliente.autocompletar('9788466623414');
    expect(r.estado).toBe('fallo');
    expect(r.estado === 'fallo' && r.motivo).toContain('ECONNRESET');
  });

  it('un 500 es "fallo"', async () => {
    const cliente = crearClienteGoodreads({
      ...CLAVES, fetchExterno: async () => new Response('nope', { status: 500 })
    });
    expect((await cliente.autocompletar('9788466623414')).estado).toBe('fallo');
  });

  it('deja valoracion en null cuando no hay valoraciones', async () => {
    const cliente = crearClienteGoodreads({
      ...CLAVES,
      fetchExterno: async () => new Response(JSON.stringify([{
        bookId: '107770288', workId: '1', bookTitleBare: 'Cuentos',
        avgRating: '0.0', ratingsCount: 0, numPages: null,
        author: { name: 'Wang Meng' }
      }]))
    });

    const datos = datosDe(await cliente.autocompletar('9789681203160'));
    expect(datos.valoracion).toBeNull();
    expect(datos.valoraciones).toBe(0);
  });
});

describe('porLegacyId por GraphQL', () => {
  it('normaliza la respuesta completa', async () => {
    const cliente = crearClienteGoodreads({
      ...CLAVES, fetchExterno: async () => new Response(GRAPHQL)
    });

    expect(await cliente.porLegacyId('12134916')).toEqual({
      estado: 'ok',
      datos: {
        legacyId: '12134916',
        workId: '2439628',
        titulo: 'El libro del día del juicio final',
        isbn13: '9788466623414',
        autor: 'Connie Willis',
        idiomaNombre: 'Spanish; Castilian',
        portadaUrl: 'https://m.media-amazon.com/images/S/compressed.photo.goodreads.com/books/1311585513i/12134916.jpg',
        descripcion: 'A mediados del siglo XXI, Kivrin decide viajar en el tiempo.<br /><br />Una historia doble.',
        generos: ['Science Fiction', 'Time Travel', 'Historical Fiction'],
        serieTitulo: 'Oxford Time Travel',
        seriePosicion: '1',
        paginas: 784,
        valoracion: 4.03,
        valoraciones: 66531,
        resenas: 7565,
        distribucion: [1331,  3327,  13306,  22950,  25617]
      } satisfies DatosGoodreads
    });
  });

  it('manda la X-Api-Key y el legacyId como entero', async () => {
    let clave: string | null = null;
    let cuerpo: unknown = null;
    const cliente = crearClienteGoodreads({
      ...CLAVES,
      fetchExterno: async (_e, init) => {
        clave = new Headers(init?.headers).get('X-Api-Key');
        cuerpo = JSON.parse(String(init?.body));
        return new Response(GRAPHQL);
      }
    });

    await cliente.porLegacyId('12134916');

    expect(clave).toBe('clave-de-prueba');
    expect((cuerpo as { variables: { id: number } }).variables.id).toBe(12134916);
  });

  it('acota los géneros a 10 y su largo a 60', async () => {
    const muchos = Array.from({ length: 25 }, (_, i) => ({ genre: { name: `g${i}`.padEnd(90, 'x') } }));
    const cliente = crearClienteGoodreads({
      ...CLAVES,
      fetchExterno: async () => new Response(JSON.stringify({
        data: { getBookByLegacyId: {
          title: 'T', description: null, bookGenres: muchos, bookSeries: [],
          details: { numPages: null },
          work: { legacyId: 1, stats: { averageRating: 3, ratingsCount: 5, textReviewsCount: 1 } }
        } }
      }))
    });

    const datos = datosDe(await cliente.porLegacyId('1'));
    expect(datos.generos).toHaveLength(10);
    expect(datos.generos.every((g) => g.length <= 60)).toBe(true);
  });

  // La plantilla usa el nombre del género como clave del {#each}: una clave
  // repetida es un error en tiempo de ejecución al hidratar. Dos géneros
  // distintos pueden colapsar al mismo texto al cortarlos a 60 caracteres.
  it('deduplica los géneros, incluso los que colapsan al truncarlos', async () => {
    const largo = 'x'.repeat(70);
    const cliente = crearClienteGoodreads({
      ...CLAVES,
      fetchExterno: async () => new Response(JSON.stringify({
        data: { getBookByLegacyId: {
          title: 'T', description: null, bookSeries: [],
          bookGenres: [
            { genre: { name: 'Fiction' } },
            { genre: { name: 'Fiction' } },
            { genre: { name: `${largo}A` } },
            { genre: { name: `${largo}B` } }
          ],
          details: { numPages: null },
          work: { legacyId: 1, stats: { averageRating: 3, ratingsCount: 5, textReviewsCount: 1 } }
        } }
      }))
    });

    const { generos } = datosDe(await cliente.porLegacyId('1'));
    expect(generos).toEqual(['Fiction', 'x'.repeat(60)]);
    expect(new Set(generos).size).toBe(generos.length);
  });

  it('acota la descripción a 8000 caracteres', async () => {
    const cliente = crearClienteGoodreads({
      ...CLAVES,
      fetchExterno: async () => new Response(JSON.stringify({
        data: { getBookByLegacyId: {
          title: 'T', description: 'x'.repeat(12_000), bookGenres: [], bookSeries: [],
          details: { numPages: null },
          work: { legacyId: 1, stats: { averageRating: 3, ratingsCount: 5, textReviewsCount: 1 } }
        } }
      }))
    });

    expect(datosDe(await cliente.porLegacyId('1')).descripcion).toHaveLength(8000);
  });

  it('un getBookByLegacyId null es "vacio" y NO cae al respaldo', async () => {
    let llamadas = 0;
    const cliente = crearClienteGoodreads({
      ...CLAVES,
      fetchExterno: async () => {
        llamadas++;
        return new Response(JSON.stringify({ data: { getBookByLegacyId: null } }));
      }
    });

    // Goodreads contestó que ese id no existe: la página diría lo mismo, así
    // que pedirla sería una petición al aire.
    expect(await cliente.porLegacyId('999999999')).toEqual({ estado: 'vacio' });
    expect(llamadas).toBe(1);
  });
});

describe('porLegacyId: respaldo por la página', () => {
  it('cae a __NEXT_DATA__ cuando GraphQL devuelve errores', async () => {
    let llamadas = 0;
    const cliente = crearClienteGoodreads({
      ...CLAVES,
      fetchExterno: async () => {
        llamadas++;
        if (llamadas === 1) {
          return new Response(JSON.stringify({ errors: [{ message: 'UnauthorizedException' }] }), { status: 401 });
        }
        return new Response(PAGINA);
      }
    });

    const datos = datosDe(await cliente.porLegacyId('12134916'));

    expect(llamadas).toBe(2);
    // La descripción viene de la variante ya sin etiquetas, que solo existe acá.
    expect(datos.descripcion).toBe('Sin etiquetas.');
    expect(datos.generos).toEqual(['Science Fiction', 'Time Travel']);
    // La serie llega por referencia y hay que resolverla contra apolloState.
    expect(datos.serieTitulo).toBe('Oxford Time Travel');
    expect(datos.valoraciones).toBe(66531);
    expect(datos.workId).toBe('2439628');
    // En apolloState el autor llega por referencia y hay que resolverlo contra
    // el grafo, igual que la serie. La portada, en cambio, viene literal.
    expect(datos.autor).toBe('Connie Willis');
    expect(datos.isbn13).toBe('9788466623414');
    expect(datos.portadaUrl).toBe('https://m.media-amazon.com/images/S/compressed.photo.goodreads.com/books/1311585513i/12134916.jpg');
  });

  it('un 200 con `errors` también cae al respaldo', async () => {
    let llamadas = 0;
    const cliente = crearClienteGoodreads({
      ...CLAVES,
      fetchExterno: async () => {
        llamadas++;
        // Clave vencida o esquema cambiado: AppSync puede responder 200 con
        // `errors`. Es un fallo del endpoint, no un libro inexistente.
        if (llamadas === 1) {
          return new Response(JSON.stringify({ errors: [{ message: 'ValidationException' }], data: null }));
        }
        return new Response(PAGINA);
      }
    });

    expect(datosDe(await cliente.porLegacyId('12134916')).titulo)
      .toBe('El libro del día del juicio final');
    expect(llamadas).toBe(2);
  });

  it('ignora los libros relacionados y toma el del legacyId pedido', async () => {
    const cliente = crearClienteGoodreads({
      ...CLAVES,
      fetchExterno: async (entrada) =>
        String(entrada).includes('/book/show/') ? new Response(PAGINA) : new Response('nope', { status: 500 })
    });

    expect(datosDe(await cliente.porLegacyId('12134916')).titulo)
      .toBe('El libro del día del juicio final');
  });

  /**
   * El respaldo NO adivina el work. La página trae los works del carrusel
   * «Readers also enjoyed», así que caer al primer `Work:` del grafo leía la
   * valoración de otro libro y la guardaba como buena durante 30 días.
   */
  it('si la referencia al work no resuelve, no toma la de otro libro', async () => {
    const paginaSinWork = JSON.stringify({
      props: { pageProps: { apolloState: {
        'Book:kca://book/principal': {
          legacyId: 12134916,
          title: 'El libro del día del juicio final',
          bookGenres: [{ genre: { name: 'Science Fiction' } }],
          bookSeries: [],
          details: { numPages: 784 },
          work: { __ref: 'Work:kca://work/que-no-esta' }
        },
        'Work:kca://work/de-un-libro-recomendado': {
          legacyId: 99999,
          stats: { averageRating: 4.9, ratingsCount: 812004, textReviewsCount: 1 }
        }
      } } }
    });
    const html = `<script id="__NEXT_DATA__" type="application/json">${paginaSinWork}</script>`;

    const cliente = crearClienteGoodreads({
      apiKey: '', urlGraphql: '', fetchExterno: async () => new Response(html)
    });

    const datos = datosDe(await cliente.porLegacyId('12134916'));
    expect(datos.valoraciones).toBe(0);
    expect(datos.valoracion).toBeNull();
    expect(datos.workId).toBeNull();
  });

  it('va directo al respaldo cuando no hay apiKey configurada', async () => {
    const urls: string[] = [];
    const cliente = crearClienteGoodreads({
      apiKey: '', urlGraphql: '',
      fetchExterno: async (entrada) => { urls.push(String(entrada)); return new Response(PAGINA); }
    });

    await cliente.porLegacyId('12134916');

    expect(urls).toHaveLength(1);
    expect(urls[0]).toContain('/book/show/12134916');
  });

  it('devuelve fallo cuando los dos fallan', async () => {
    const cliente = crearClienteGoodreads({
      ...CLAVES, fetchExterno: async () => new Response('', { status: 202 })
    });
    expect((await cliente.porLegacyId('12134916')).estado).toBe('fallo');
  });

  it('rechaza un legacyId que no es un entero, sin salir a la red', async () => {
    let llamadas = 0;
    const cliente = crearClienteGoodreads({
      ...CLAVES, fetchExterno: async () => { llamadas++; return new Response(GRAPHQL); }
    });

    // `vacio` y no `fallo`: un id local malformado no se arregla reintentando.
    expect(await cliente.porLegacyId('12134916/../../etc')).toEqual({ estado: 'vacio' });
    expect(llamadas).toBe(0);
  });

  it('descarta una portada que no es una dirección web', async () => {
    const html = `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({
      props: { pageProps: { apolloState: {
        'Book:kca://book/principal': {
          legacyId: 12134916,
          title: 'El libro del día del juicio final',
          imageUrl: 'javascript:alert(1)',
          bookGenres: [], bookSeries: [], details: {},
          work: { __ref: 'Work:kca://work/principal' }
        },
        'Work:kca://work/principal': { legacyId: 2439628, stats: { ratingsCount: 0 } }
      } } }
    })}</script>`;

    const cliente = crearClienteGoodreads({
      apiKey: '', urlGraphql: '', fetchExterno: async () => new Response(html)
    });

    const datos = datosDe(await cliente.porLegacyId('12134916'));
    expect(datos.portadaUrl).toBeNull();
    expect(datos.isbn13).toBeNull();
    expect(datos.autor).toBeNull();
  });
});
