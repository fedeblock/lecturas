import { pendientesDeEnriquecer, vaciarColaEnriquecimiento } from '../src/lib/server/enriquecimiento/trabajos';

/**
 * El worker del enriquecimiento, para el cron nocturno.
 *
 * NO HACE NADA si la cola está vacía, que es el caso de casi todas las noches: una
 * consulta, un mensaje y termina. Por eso puede correr todos los días sin pensarlo
 * —no hace falta ninguna condición en el crontab ni ninguna marca de «sucio» en la
 * base: la cola misma es la marca.
 *
 * Antes hacía 25 y paraba. Una sesión de escaneo larga deja trescientos ISBN sin
 * ficha, y a 25 por noche eso era doce noches para vaciarla, sin que nadie pudiera
 * ver por qué tardaba tanto. Ahora vacía en tandas, con una pausa entre una y otra
 * por cortesía con Open Library e Inventaire, que son gratis.
 *
 * Sale con 0 aunque queden pendientes: que un proveedor esté caído no es un fallo
 * del cron, y un código distinto de cero llenaría el correo del administrador de
 * avisos que no requieren nada de él. Lo que sí hace es DECIRLO en la salida.
 */
const pendientes = await pendientesDeEnriquecer();
if (pendientes === 0) {
  console.log('Nada que enriquecer.');
  process.exit(0);
}

console.log(`${pendientes} ISBN esperando datos.`);
const r = await vaciarColaEnriquecimiento();
console.log(
  `${r.completados} enriquecidos, ${r.reintentados} para más tarde, ${r.errores} descartados ` +
  `(${r.tandas} ${r.tandas === 1 ? 'tanda' : 'tandas'}).` +
  (r.quedaronPendientes > 0 ? ` Quedan ${r.quedaronPendientes} para la próxima corrida.` : '')
);
process.exit(0);
