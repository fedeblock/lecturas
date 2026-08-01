import { crearClienteOpenRouter } from '../src/lib/server/busqueda/openrouter-embeddings';
import { procesarIndexacionPendiente } from '../src/lib/server/busqueda/procesador-indexacion';

try {
  const cliente = crearClienteOpenRouter({ modelo: 'openai/text-embedding-3-small' });
  const informe = await procesarIndexacionPendiente({ cliente });
  console.log(JSON.stringify(informe));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
