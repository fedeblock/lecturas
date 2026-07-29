import { procesarTrabajosEnriquecimiento } from '../src/lib/server/enriquecimiento/trabajos';

const resultado = await procesarTrabajosEnriquecimiento();
console.log(JSON.stringify(resultado));
