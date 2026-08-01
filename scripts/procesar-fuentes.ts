import { enriquecerEdicionesConIsbn } from '../src/lib/server/enriquecimiento/fuentes';

console.log(JSON.stringify(await enriquecerEdicionesConIsbn()));
process.exit(0);
