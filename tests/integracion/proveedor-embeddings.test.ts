import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { db } from '../../src/lib/server/db';
import { edicion, fragmentoSemantico, obra } from '../../src/lib/server/db/schema';
import { crearClienteEmbeddings } from '../../src/lib/server/busqueda/cliente-embeddings';
import { buscarHibrida } from '../../src/lib/server/busqueda/hibrida';
import { indexarEdicion } from '../../src/lib/server/busqueda/indice-semantico';
import { actions } from '../../src/routes/admin/catalogo/+page.server';

const vector = () => [1, ...Array(1023).fill(0)];

/** Contesta como OpenRouter o como Ollama según a quién le pregunten. */
function proveedoresFalsos() {
  const urls: string[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    urls.push(url);
    const textos: string[] = JSON.parse(String(init.body)).input;
    return new Response(JSON.stringify(url.includes('openrouter.ai')
      ? { data: textos.map((_, index) => ({ index, embedding: vector() })) }
      : { embeddings: textos.map(vector) }));
  });
  return urls;
}

async function crearEdicion() {
  const titulo = `Proveedores ${randomUUID()}`;
  const [libro] = await db.insert(obra).values({
    tituloCanonico: titulo, tituloNorm: titulo.toLowerCase()
  }).returning();
  const [publicacion] = await db.insert(edicion).values({
    obraId: libro.id, titulo, tituloNorm: titulo.toLowerCase(), idioma: 'spa'
  }).returning();
  return publicacion.id;
}

function indexarComoAdmin() {
  const formData = new FormData();
  formData.set('cuantas', '10');
  return actions.indexarSemantica({
    request: new Request('http://localhost/admin/catalogo', { method: 'POST', body: formData }),
    locals: { usuario: { rol: 'admin' } }
  } as never);
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('cambio de proveedor de embeddings', () => {
  it('guarda un índice por proveedor y busca solo en el activo', async () => {
    vi.stubEnv('OPENROUTER_API_KEY', 'clave-de-prueba');
    vi.stubEnv('OLLAMA_URL', '');
    const urls = proveedoresFalsos();
    const edicionId = await crearEdicion();

    vi.stubEnv('EMBEDDING_PROVIDER', 'openrouter');
    await indexarEdicion(edicionId, crearClienteEmbeddings());
    vi.stubEnv('EMBEDDING_PROVIDER', 'ollama');
    await indexarEdicion(edicionId, crearClienteEmbeddings());

    const filas = await db.select({ espacio: fragmentoSemantico.espacio })
      .from(fragmentoSemantico).where(eq(fragmentoSemantico.edicionId, edicionId));
    expect(new Set(filas.map(({ espacio }) => espacio))).toEqual(new Set([
      'openai/text-embedding-3-small:dimensions=1024:chunks=v1',
      'ollama/bge-m3:dimensions=1024:chunks=v1'
    ]));

    urls.length = 0;
    await buscarHibrida('desierto', {
      buscarTexto: async () => [],
      buscarPorIds: async () => []
    });
    expect(urls).toEqual(['http://localhost:11434/api/embed']);
  });

  it('el panel actualiza el índice con Ollama sin clave de OpenRouter', async () => {
    vi.stubEnv('OPENROUTER_API_KEY', '');
    vi.stubEnv('EMBEDDING_PROVIDER', 'ollama');
    proveedoresFalsos();

    await expect(indexarComoAdmin()).resolves.toHaveProperty('indexacionSemantica');
  });

  it('el panel sigue pidiendo la clave con OpenRouter', async () => {
    vi.stubEnv('OPENROUTER_API_KEY', '');
    vi.stubEnv('EMBEDDING_PROVIDER', '');

    await expect(indexarComoAdmin()).resolves.toMatchObject({ status: 400 });
  });
});
