import type { FetchExterno } from '../enriquecimiento/tipos';
import type { ClienteEmbeddings } from './openrouter-embeddings';
import { m } from '$lib/paraglide/messages.js';

const URL_PREDETERMINADA = 'http://localhost:11434';
const MODELO = 'bge-m3';
// El espacio sale del modelo y NO de EMBEDDING_SPACE: esa variable nombra el
// índice de OpenRouter, y compartirlo mezclaría vectores que no se comparan.
const ESPACIO = `ollama/${MODELO}:dimensions=1024:chunks=v1`;
const DIMENSIONES = 1024;
// El indexador manda hasta 256 textos juntos. Se reparten por precaución, para
// que un servidor sin GPU no agote el plazo de una petición.
const TEXTOS_POR_PETICION = 16;

export function crearClienteOllama(opciones: {
  url?: string;
  fetchExterno?: FetchExterno;
} = {}): ClienteEmbeddings {
  const url = (opciones.url ?? (process.env.OLLAMA_URL || URL_PREDETERMINADA)).replace(/\/+$/, '');
  const fetchExterno = opciones.fetchExterno ?? fetch;

  return {
    modelo: MODELO,
    espacio: ESPACIO,
    dimensiones: DIMENSIONES,
    async embed(textos, tipo) {
      const vectores: number[][] = [];
      for (let inicio = 0; inicio < textos.length; inicio += TEXTOS_POR_PETICION) {
        const grupo = textos.slice(inicio, inicio + TEXTOS_POR_PETICION);
        const respuesta = await fetchExterno(`${url}/api/embed`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ model: MODELO, input: grupo }),
          // Quien busca está esperando; la indexación puede aguardar a que el
          // modelo cargue.
          signal: AbortSignal.timeout(tipo === 'search_query' ? 20_000 : 120_000)
        });
        if (!respuesta.ok) throw new Error(m.dom_ollama_fallo({ estado: respuesta.status }));
        const cuerpo = await respuesta.json() as { embeddings?: unknown[] };
        const filas = cuerpo.embeddings ?? [];
        if (filas.length !== grupo.length || filas.some((fila) =>
          !Array.isArray(fila)
          || fila.length !== DIMENSIONES
          || !fila.every((valor) => typeof valor === 'number' && Number.isFinite(valor))
        )) {
          throw new Error(m.dom_ollama_invalidos());
        }
        vectores.push(...filas as number[][]);
      }
      return vectores;
    }
  };
}
