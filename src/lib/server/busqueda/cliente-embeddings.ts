import { crearClienteOllama } from './ollama-embeddings';
import { crearClienteOpenRouter, type ClienteEmbeddings } from './openrouter-embeddings';
import { m } from '$lib/paraglide/messages.js';

export type ProveedorEmbeddings = 'openrouter' | 'ollama';

export function proveedorEmbeddings(): ProveedorEmbeddings {
  const proveedor = process.env.EMBEDDING_PROVIDER || 'openrouter';
  if (proveedor !== 'openrouter' && proveedor !== 'ollama') {
    throw new Error(m.dom_embeddings_proveedor());
  }
  return proveedor;
}

/**
 * El único sitio donde se elige proveedor. Buscar e indexar tienen que usar el
 * mismo: cada uno escribe y lee su propio espacio.
 */
export function crearClienteEmbeddings(opciones: {
  /** Solo para OpenRouter; Ollama usa siempre su modelo. */
  modeloOpenRouter?: string;
} = {}): ClienteEmbeddings {
  return proveedorEmbeddings() === 'ollama'
    ? crearClienteOllama()
    : crearClienteOpenRouter({ modelo: opciones.modeloOpenRouter });
}
