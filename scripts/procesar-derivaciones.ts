import { crearClienteGptOss } from '../src/lib/server/enriquecimiento/gpt-oss';
import { procesarDerivaciones } from '../src/lib/server/enriquecimiento/procesador-derivaciones';

const cliente = crearClienteGptOss();
const informe = await procesarDerivaciones({ cliente, tamanoPagina: 25 });

console.log(JSON.stringify(informe));
process.exit(0);
