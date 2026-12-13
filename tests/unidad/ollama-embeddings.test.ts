import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { crearClienteEmbeddings } from '../../src/lib/server/busqueda/cliente-embeddings';
import { crearClienteOllama } from '../../src/lib/server/busqueda/ollama-embeddings';

const vector = (valor: number) => Array.from({ length: 1024 }, () => valor);

/** Un Ollama de mentira: devuelve un vector por texto y anota lo que le piden. */
function ollamaFalso() {
  const peticiones: Array<{ url: string; cuerpo: { model: string; input: string[] } }> = [];
  const fetchExterno = async (url: string | URL | Request, init?: RequestInit) => {
    const cuerpo = JSON.parse(String(init?.body));
    peticiones.push({ url: String(url), cuerpo });
    return new Response(JSON.stringify({
      embeddings: cuerpo.input.map((texto: string) => vector(Number(texto)))
    }));
  };
  return { peticiones, fetchExterno };
}

beforeEach(() => {
  vi.stubEnv('EMBEDDING_PROVIDER', '');
  vi.stubEnv('OLLAMA_URL', '');
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('cliente de embeddings Ollama', () => {
  it('pide bge-m3 a la dirección local y no manda ninguna clave', async () => {
    let cabeceras: HeadersInit | undefined;
    const falso = ollamaFalso();
    const cliente = crearClienteOllama({
      fetchExterno: (url, init) => {
        cabeceras = init?.headers;
        return falso.fetchExterno(url, init);
      }
    });

    await expect(cliente.embed(['1', '2'], 'search_document')).resolves.toEqual([vector(1), vector(2)]);
    expect(falso.peticiones).toEqual([{
      url: 'http://localhost:11434/api/embed',
      cuerpo: { model: 'bge-m3', input: ['1', '2'] }
    }]);
    expect(cabeceras).toEqual({ 'Content-Type': 'application/json' });
  });

  it('usa OLLAMA_URL, con o sin barra final', async () => {
    vi.stubEnv('OLLAMA_URL', 'http://otra-maquina:11434/');
    const falso = ollamaFalso();

    await crearClienteOllama({ fetchExterno: falso.fetchExterno }).embed(['1'], 'search_query');

    expect(falso.peticiones[0].url).toBe('http://otra-maquina:11434/api/embed');
  });

  it('guarda en un espacio propio aunque EMBEDDING_SPACE nombre el de OpenRouter', () => {
    vi.stubEnv('EMBEDDING_SPACE', 'openai/text-embedding-3-small:dimensions=1024:chunks=v1');
    vi.stubEnv('EMBEDDING_MODEL_QUERY', 'openai/text-embedding-3-small');

    expect(crearClienteOllama()).toMatchObject({
      modelo: 'bge-m3',
      espacio: 'ollama/bge-m3:dimensions=1024:chunks=v1',
      dimensiones: 1024
    });
  });

  it('reparte un lote grande en peticiones de 16 y conserva el orden', async () => {
    const falso = ollamaFalso();
    const textos = Array.from({ length: 40 }, (_, i) => String(i));

    const vectores = await crearClienteOllama({ fetchExterno: falso.fetchExterno })
      .embed(textos, 'search_document');

    expect(falso.peticiones.map(({ cuerpo }) => cuerpo.input.length)).toEqual([16, 16, 8]);
    expect(vectores.map((v) => v[0])).toEqual(textos.map(Number));
  });

  it('no llama a la red sin textos', async () => {
    const falso = ollamaFalso();

    await expect(crearClienteOllama({ fetchExterno: falso.fetchExterno }).embed([], 'search_document'))
      .resolves.toEqual([]);
    expect(falso.peticiones).toEqual([]);
  });

  it.each([
    ['ningún vector', {}],
    ['menos vectores que textos', { embeddings: [vector(1)] }],
    ['otra cantidad de dimensiones', { embeddings: [vector(1), vector(2).slice(1)] }],
    ['un valor no numérico', { embeddings: [vector(1), [...vector(2).slice(1), null]] }]
  ])('rechaza una respuesta con %s', async (_caso, cuerpo) => {
    const cliente = crearClienteOllama({
      fetchExterno: async () => new Response(JSON.stringify(cuerpo))
    });

    await expect(cliente.embed(['1', '2'], 'search_document')).rejects.toThrow('Ollama devolvió');
  });

  it('dice el estado cuando Ollama rechaza la petición', async () => {
    const cliente = crearClienteOllama({
      fetchExterno: async () => new Response('model not found', { status: 404 })
    });

    await expect(cliente.embed(['1'], 'search_query')).rejects.toThrow('404');
  });
});

describe('crearClienteEmbeddings', () => {
  it('usa OpenRouter mientras no se configure otra cosa', () => {
    expect(crearClienteEmbeddings().espacio)
      .toBe('openai/text-embedding-3-small:dimensions=1024:chunks=v1');
  });

  it('usa Ollama con EMBEDDING_PROVIDER=ollama', () => {
    vi.stubEnv('EMBEDDING_PROVIDER', 'ollama');

    expect(crearClienteEmbeddings().espacio).toBe('ollama/bge-m3:dimensions=1024:chunks=v1');
  });

  it('rechaza un proveedor desconocido en vez de caer en OpenRouter', () => {
    vi.stubEnv('EMBEDDING_PROVIDER', 'olama');

    expect(() => crearClienteEmbeddings()).toThrow('EMBEDDING_PROVIDER');
  });
});
