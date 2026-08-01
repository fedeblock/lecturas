import { describe, expect, it } from 'vitest';
import { buscarBnePorIsbn } from '../../src/lib/server/enriquecimiento/bne';
import { buscarGoogleBooksPorIsbn } from '../../src/lib/server/enriquecimiento/google-books';
import { buscarWikidataPorIsbn } from '../../src/lib/server/enriquecimiento/wikidata';

describe('buscarBnePorIsbn', () => {
  it('normaliza el registro Dublin Core de una edición española', async () => {
    const resultado = await buscarBnePorIsbn('9788499180304', async () => new Response(`
      <srw:searchRetrieveResponse xmlns:srw="http://www.loc.gov/zing/srw/">
        <srw:records><srw:record><srw:recordData>
          <oai_dc:dc xmlns:oai_dc="http://www.openarchives.org/OAI/2.0/oai_dc/"
                     xmlns:dc="http://purl.org/dc/elements/1.1/">
            <dc:title>El hombre duplicado</dc:title>
            <dc:creator>José Saramago</dc:creator>
            <dc:publisher>Alfaguara</dc:publisher>
            <dc:date>2002</dc:date>
            <dc:language>spa</dc:language>
            <dc:subject>Novela portuguesa</dc:subject>
          </oai_dc:dc>
        </srw:recordData></srw:record></srw:records>
      </srw:searchRetrieveResponse>
    `));

    expect(resultado).toMatchObject({
      proveedor: 'bne', claveExterna: null,
      propuesta: {
        titulo: 'El hombre duplicado', autores: ['José Saramago'], editorial: 'Alfaguara',
        anio: 2002, idioma: 'spa', tags: ['Novela portuguesa']
      }
    });
  });

  it('devuelve null si BNE no devuelve registros', async () => {
    await expect(buscarBnePorIsbn('9788499180304', async () => new Response(`
      <srw:searchRetrieveResponse xmlns:srw="http://www.loc.gov/zing/srw/"><srw:numberOfRecords>0</srw:numberOfRecords></srw:searchRetrieveResponse>
    `))).resolves.toBeNull();
  });
});

describe('buscarGoogleBooksPorIsbn', () => {
  it('normaliza una edición y conserva la URL de portada candidata', async () => {
    const resultado = await buscarGoogleBooksPorIsbn('9788499180304', async () => new Response(JSON.stringify({
      items: [{
        id: 'google-id', volumeInfo: {
          title: 'El hombre duplicado', authors: ['José Saramago'], publisher: 'Alfaguara',
          publishedDate: '2002-09-01', language: 'es', pageCount: 416,
          description: 'Un profesor descubre a su doble.', categories: ['Ficción'],
          imageLinks: { thumbnail: 'http://books.google.test/cover.jpg' }
        }
      }]
    })));

    expect(resultado).toMatchObject({
      proveedor: 'google-books', claveExterna: 'google-id',
      propuesta: {
        titulo: 'El hombre duplicado', autores: ['José Saramago'], editorial: 'Alfaguara',
        anio: 2002, idioma: 'spa', paginas: 416, sinopsis: 'Un profesor descubre a su doble.',
        tags: ['Ficción']
      },
      portadaUrl: 'https://books.google.test/cover.jpg'
    });
  });
});

describe('buscarWikidataPorIsbn', () => {
  it('acepta únicamente un resultado que declara el ISBN consultado', async () => {
    const resultado = await buscarWikidataPorIsbn('9788499180304', async () => new Response(JSON.stringify({
      results: { bindings: [{
        item: { value: 'http://www.wikidata.org/entity/Q123' },
        titulo: { value: 'El hombre duplicado' },
        autor: { value: 'José Saramago' },
        idioma: { value: 'es' }, tema: { value: 'Novela' }, isbn: { value: '9788499180304' }
      }] }
    })));

    expect(resultado).toMatchObject({
      proveedor: 'wikidata', claveExterna: 'Q123',
      propuesta: { titulo: 'El hombre duplicado', autores: ['José Saramago'], idioma: 'spa', tags: ['Novela'] }
    });
  });

  it('rechaza una coincidencia que no confirma el ISBN', async () => {
    await expect(buscarWikidataPorIsbn('9788499180304', async () => new Response(JSON.stringify({
      results: { bindings: [{ isbn: { value: '9780000000000' } }] }
    })))).resolves.toBeNull();
  });
});
