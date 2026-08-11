import type { FetchExterno } from '../enriquecimiento/tipos';
import { m } from '$lib/paraglide/messages.js';

export type TipoEntradaEmbedding = 'search_document' | 'search_query';

export type ClienteEmbeddings = {
  modelo: string;
  espacio: string;
  dimensiones: number;
  embed(textos: string[], tipo: TipoEntradaEmbedding): Promise<number[][]>;
};

const MODELO_QUERY = 'openai/text-embedding-3-small';
const ESPACIO = 'openai/text-embedding-3-small:dimensions=1024:chunks=v1';
const DIMENSIONES = 1024;

export function crearClienteOpenRouter(opciones: {
  apiKey?: string;
  modelo?: string;
  espacio?: string;
  dimensiones?: number;
  fetchExterno?: FetchExterno;
} = {}): ClienteEmbeddings {
  const apiKey = opciones.apiKey ?? process.env.OPENROUTER_API_KEY ?? '';
  const modelo = opciones.modelo ?? process.env.EMBEDDING_MODEL_QUERY ?? MODELO_QUERY;
  const espacio = opciones.espacio ?? process.env.EMBEDDING_SPACE ?? ESPACIO;
  const dimensiones = opciones.dimensiones ?? Number(process.env.EMBEDDING_DIMENSIONS ?? DIMENSIONES);
  const fetchExterno = opciones.fetchExterno ?? fetch;
  if (modelo !== MODELO_QUERY) {
    throw new Error(m.dom_embeddings_modelo());
  }
  if (dimensiones !== DIMENSIONES) {
    throw new Error(m.dom_embeddings_dimensiones());
  }

  return {
    modelo,
    espacio,
    dimensiones,
    async embed(textos, tipo) {
      if (!apiKey) throw new Error(m.dom_embeddings_sin_clave());
      if (textos.length === 0) return [];
      const respuesta = await fetchExterno('https://openrouter.ai/api/v1/embeddings', {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          input: textos,
          model: modelo,
          dimensions: dimensiones,
          provider: { data_collection: 'deny' }
        }),
        signal: AbortSignal.timeout(20_000)
      });
      if (!respuesta.ok) throw new Error(m.dom_embeddings_fallo({ estado: respuesta.status }));
      const cuerpo = await respuesta.json() as { data?: Array<{ index?: unknown; embedding?: unknown }> };
      const filas = cuerpo.data ?? [];
      if (filas.length !== textos.length || filas.some((fila, indice) =>
        fila.index !== indice
        || !Array.isArray(fila.embedding)
        || fila.embedding.length !== dimensiones
        || !fila.embedding.every((valor) => typeof valor === 'number' && Number.isFinite(valor))
      )) {
        throw new Error(m.dom_embeddings_invalidos());
      }
      return filas.map((fila) => fila.embedding as number[]);
    }
  };
}
