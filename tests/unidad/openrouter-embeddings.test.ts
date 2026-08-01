import { describe, expect, it } from 'vitest';
import { crearClienteOpenRouter } from '../../src/lib/server/busqueda/openrouter-embeddings';

const vector = (valor: number) => Array.from({ length: 1024 }, () => valor);

describe('cliente de embeddings OpenRouter', () => {
  it('rechaza el sufijo batch obsoleto antes de llamar a OpenRouter', () => {
    expect(() => crearClienteOpenRouter({
      apiKey: 'secreto',
      modelo: 'openai/text-embedding-3-small:batch'
    })).toThrow('modelo de embeddings permitido');
  });

  it('envía lotes como un array con el modelo permitido, dimensiones y sin input_type', async () => {
    let cuerpo: unknown;
    const cliente = crearClienteOpenRouter({
      apiKey: 'secreto', modelo: 'openai/text-embedding-3-small',
      fetchExterno: async (_url, init) => {
        cuerpo = JSON.parse(String(init?.body));
        return new Response(JSON.stringify({ data: [{ index: 0, embedding: vector(1) }, { index: 1, embedding: vector(2) }] }));
      }
    });

    await expect(cliente.embed(['uno', 'dos'], 'search_document')).resolves.toEqual([vector(1), vector(2)]);
    expect(cuerpo).toEqual({
      input: ['uno', 'dos'],
      model: 'openai/text-embedding-3-small',
      dimensions: 1024,
      provider: { data_collection: 'deny' }
    });
  });

  it('expone la configuración predeterminada de consulta', () => {
    const cliente = crearClienteOpenRouter({ apiKey: 'secreto' });

    expect(cliente).toMatchObject({
      modelo: 'openai/text-embedding-3-small',
      espacio: 'openai/text-embedding-3-small:dimensions=1024:chunks=v1',
      dimensiones: 1024
    });
  });

  it('rechaza modelos o dimensiones fuera del espacio vectorial permitido', () => {
    expect(() => crearClienteOpenRouter({
      apiKey: 'secreto', modelo: 'proveedor/modelo-no-permitido'
    })).toThrow('modelo de embeddings permitido');
    expect(() => crearClienteOpenRouter({
      apiKey: 'secreto', dimensiones: 768
    })).toThrow('1024 dimensiones');
  });

  it.each([
    ['una dimensión incorrecta', vector(1).slice(1)],
    ['NaN', [...vector(1).slice(0, -1), Number.NaN]],
    ['Infinity', [...vector(1).slice(0, -1), Number.POSITIVE_INFINITY]],
    ['un valor no numérico', [...vector(1).slice(0, -1), 'uno']]
  ])('rechaza un vector con %s', async (_caso, embedding) => {
    const cliente = crearClienteOpenRouter({
      apiKey: 'secreto',
      fetchExterno: async () => new Response(JSON.stringify({ data: [{ index: 0, embedding }] }))
    });

    await expect(cliente.embed(['uno'], 'search_document')).rejects.toThrow('inválidos');
  });

  it.each([
    ['índices repetidos', [{ index: 0, embedding: vector(1) }, { index: 0, embedding: vector(2) }]],
    ['un índice ausente', [{ index: 0, embedding: vector(1) }]],
    ['índices fuera de orden', [{ index: 1, embedding: vector(2) }, { index: 0, embedding: vector(1) }]]
  ])('rechaza %s', async (_caso, data) => {
    const cliente = crearClienteOpenRouter({
      apiKey: 'secreto',
      fetchExterno: async () => new Response(JSON.stringify({ data }))
    });

    await expect(cliente.embed(['uno', 'dos'], 'search_document')).rejects.toThrow('inválidos');
  });

  it('rechaza un hueco entre índices aunque la cantidad de filas coincida', async () => {
    const cliente = crearClienteOpenRouter({
      apiKey: 'secreto',
      fetchExterno: async () => new Response(JSON.stringify({ data: [
        { index: 0, embedding: vector(1) },
        { index: 2, embedding: vector(2) }
      ] }))
    });

    await expect(cliente.embed(['uno', 'dos'], 'search_document')).rejects.toThrow('inválidos');
  });

  it('no intenta llamar a la red sin clave', async () => {
    const cliente = crearClienteOpenRouter({ apiKey: '' });
    await expect(cliente.embed(['uno'], 'search_query')).rejects.toThrow('OPENROUTER_API_KEY');
  });
});
