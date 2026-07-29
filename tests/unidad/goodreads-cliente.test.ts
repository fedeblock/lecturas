import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { crearClienteGoodreads } from '../../src/lib/server/goodreads/cliente';

const AUTOCOMPLETAR = readFileSync('tests/fixtures/goodreads-autocompletar.json', 'utf8');
const GRAPHQL = readFileSync('tests/fixtures/goodreads-graphql.json', 'utf8');
const PAGINA = readFileSync('tests/fixtures/goodreads-pagina.html', 'utf8');

const CLAVES = { apiKey: 'clave-de-prueba', urlGraphql: 'https://graphql.ejemplo/graphql' };

describe('autocompletar', () => {
  it('convierte la respuesta a una identidad, con avgRating de texto a número', async () => {
    const cliente = crearClienteGoodreads({
      ...CLAVES, fetchExterno: async () => new Response(AUTOCOMPLETAR)
    });

    expect(await cliente.autocompletar('9788466623414')).toEqual({
      legacyId: '12134916',
      workId: '2439628',
      tituloDesnudo: 'El libro del día del juicio final',
      autor: 'Connie Willis',
      valoracion: 4.03,
      valoraciones: 66531,
      paginas: 784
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

  it('devuelve null con un array vacío', async () => {
    const cliente = crearClienteGoodreads({
      ...CLAVES, fetchExterno: async () => new Response('[]')
    });
    expect(await cliente.autocompletar('nada')).toBeNull();
  });

  it('devuelve null ante el 202 vacío con que Cloudflare corta', async () => {
    const cliente = crearClienteGoodreads({
      ...CLAVES, fetchExterno: async () => new Response('', { status: 202 })
    });
    expect(await cliente.autocompletar('9788466623414')).toBeNull();
  });

  it('devuelve null sin lanzar cuando la red falla', async () => {
    const cliente = crearClienteGoodreads({
      ...CLAVES, fetchExterno: async () => { throw new Error('ECONNRESET'); }
    });
    expect(await cliente.autocompletar('9788466623414')).toBeNull();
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

    const identidad = await cliente.autocompletar('9789681203160');
    expect(identidad?.valoracion).toBeNull();
    expect(identidad?.valoraciones).toBe(0);
  });
});

describe('porLegacyId por GraphQL', () => {
  it('normaliza la respuesta completa', async () => {
    const cliente = crearClienteGoodreads({
      ...CLAVES, fetchExterno: async () => new Response(GRAPHQL)
    });

    expect(await cliente.porLegacyId('12134916')).toEqual({
      legacyId: '12134916',
      workId: '2439628',
      titulo: 'El libro del día del juicio final',
      descripcion: 'A mediados del siglo XXI, Kivrin decide viajar en el tiempo.<br /><br />Una historia doble.',
      generos: ['Science Fiction', 'Time Travel', 'Historical Fiction'],
      serieTitulo: 'Oxford Time Travel',
      seriePosicion: '1',
      paginas: 784,
      valoracion: 4.03,
      valoraciones: 66531,
      resenas: 7565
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

    const datos = await cliente.porLegacyId('1');
    expect(datos?.generos).toHaveLength(10);
    expect(datos!.generos.every((g) => g.length <= 60)).toBe(true);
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

    expect((await cliente.porLegacyId('1'))!.descripcion).toHaveLength(8000);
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

    const datos = await cliente.porLegacyId('12134916');

    expect(llamadas).toBe(2);
    // La descripción viene de la variante ya sin etiquetas, que solo existe acá.
    expect(datos?.descripcion).toBe('Sin etiquetas.');
    expect(datos?.generos).toEqual(['Science Fiction', 'Time Travel']);
    // La serie llega por referencia y hay que resolverla contra apolloState.
    expect(datos?.serieTitulo).toBe('Oxford Time Travel');
    expect(datos?.valoraciones).toBe(66531);
    expect(datos?.workId).toBe('2439628');
  });

  it('ignora los libros relacionados y toma el del legacyId pedido', async () => {
    const cliente = crearClienteGoodreads({
      ...CLAVES,
      fetchExterno: async (entrada) =>
        String(entrada).includes('/book/show/') ? new Response(PAGINA) : new Response('{"errors":[]}', { status: 500 })
    });

    expect((await cliente.porLegacyId('12134916'))?.titulo)
      .toBe('El libro del día del juicio final');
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

  it('devuelve null cuando los dos fallan', async () => {
    const cliente = crearClienteGoodreads({
      ...CLAVES, fetchExterno: async () => new Response('', { status: 202 })
    });
    expect(await cliente.porLegacyId('12134916')).toBeNull();
  });

  it('rechaza un legacyId que no es un entero, sin salir a la red', async () => {
    let llamadas = 0;
    const cliente = crearClienteGoodreads({
      ...CLAVES, fetchExterno: async () => { llamadas++; return new Response(GRAPHQL); }
    });

    expect(await cliente.porLegacyId('12134916/../../etc')).toBeNull();
    expect(llamadas).toBe(0);
  });
});
