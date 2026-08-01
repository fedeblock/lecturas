import { indexarEnLotes } from '../src/lib/server/busqueda/indexador-lotes';
import { crearClienteOpenRouter } from '../src/lib/server/busqueda/openrouter-embeddings';

const cliente = crearClienteOpenRouter({
  modelo: process.env.EMBEDDING_MODEL_BATCH
    ?? 'openai/text-embedding-3-small'
});

console.log(JSON.stringify(await indexarEnLotes({ cliente })));
process.exit(0);
