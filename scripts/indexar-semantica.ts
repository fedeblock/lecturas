import { indexarEnLotes } from '../src/lib/server/busqueda/indexador-lotes';
import { crearClienteEmbeddings } from '../src/lib/server/busqueda/cliente-embeddings';

const cliente = crearClienteEmbeddings({
  modeloOpenRouter: process.env.EMBEDDING_MODEL_BATCH
    ?? 'openai/text-embedding-3-small'
});

console.log(JSON.stringify(await indexarEnLotes({ cliente })));
process.exit(0);
