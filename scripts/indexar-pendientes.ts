import { crearClienteEmbeddings } from '../src/lib/server/busqueda/cliente-embeddings';
import { procesarIndexacionPendiente } from '../src/lib/server/busqueda/procesador-indexacion';
import { cliente as clientePostgres } from '../src/lib/server/db';

try {
  const cliente = crearClienteEmbeddings({ modeloOpenRouter: 'openai/text-embedding-3-small' });
  const informe = await procesarIndexacionPendiente({ cliente });
  console.log(JSON.stringify(informe));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
} finally {
  try {
    await clientePostgres.end();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
