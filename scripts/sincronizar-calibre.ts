/**
 * Corre el sincronizado de Calibre desde la línea de comandos.
 *
 * Hace EXACTAMENTE lo mismo que el botón de `/admin/catalogo`: la misma
 * función, la misma ruta del entorno, el mismo propietario para las altas. No
 * reimplementa nada — si el sync cambia, esto cambia con él.
 *
 * Existe para poder correrlo en el servidor sin abrir un navegador ni tener una
 * sesión, que es lo que hace falta en un despliegue o cuando la corrida es larga
 * y conviene verla en un terminal.
 *
 *   npm run sincronizar:calibre -- <id-del-propietario>
 *
 * Y dentro del contenedor:
 *
 *   docker compose exec web node --experimental-strip-types \
 *     --import ./scripts/lib/registrar-hooks.mjs scripts/sincronizar-calibre.ts <id>
 *
 * **La guarda de esta puerta es el acceso al shell.** El docblock de
 * `calibre/sync.ts` avisa de que ninguna de sus funciones comprueba quién la
 * llama y de que toda ruta que la invoque tiene que poner la suya: la de la
 * pantalla de admin es `rol !== 'admin'`, y la de acá es que para ejecutarla hay
 * que estar dentro de la máquina. Se dice en voz alta para que nadie la exponga
 * por HTTP dando por hecho que ya comprueba algo.
 *
 * El `propietarioId` va explícito y no se adivina: es a nombre de quién quedan
 * los ejemplares digitales que se den de alta, y eso no lo debe decidir un
 * script. `npm run usuarios -- listar` los muestra.
 */
import { sincronizarCalibre } from '../src/lib/server/calibre/sync.ts';
import { cliente } from '../src/lib/server/db/index.ts';

const propietarioId = Number(process.argv[2]);
if (!Number.isInteger(propietarioId) || propietarioId <= 0) {
  console.error('Uso: sincronizar-calibre.ts <id-del-propietario>');
  console.error('Los ids salen de: npm run usuarios -- listar');
  process.exit(1);
}

const rutaLibreria = process.env.CALIBRE_LIBRARY_PATH;
if (!rutaLibreria) {
  console.error('Falta CALIBRE_LIBRARY_PATH: no sé dónde está la biblioteca de Calibre.');
  process.exit(1);
}

console.log(`Biblioteca: ${rutaLibreria}`);
console.log(`Altas a nombre de la cuenta ${propietarioId}\n`);

const empezo = Date.now();
try {
  const r = await sincronizarCalibre({
    rutaLibreria,
    propietarioId,
    // Cada 200 y no cada 50: en un terminal, cuarenta renglones de avance para
    // dos mil libros informan lo mismo que ocho y se leen mejor.
    cadaCuantos: 200,
    alProgresar: async (p) => {
      const hechos = p.nuevos + p.actualizados + p.existentes + p.enRevision;
      console.log(`   … ${hechos}/${p.leidos}`);
    }
  });

  console.log(`\nListo en ${Math.round((Date.now() - empezo) / 1000)} s.\n`);
  console.log(`  Leídos de Calibre ....... ${r.leidos}`);
  console.log(`  Nuevos .................. ${r.nuevos}`);
  console.log(`  Actualizados ............ ${r.actualizados}`);
  console.log(`  Ya estaban .............. ${r.existentes}  (${r.omitidos} omitidos por huella)`);
  console.log(`  A la cola de revisión ... ${r.enRevision}`);
  if (r.conflictos > 0) {
    console.log(`\n  ⚠ ${r.conflictos} ISBN no se escribieron: ya los tiene otra edición.`);
    console.log('    Son ediciones duplicadas que hay que fundir a mano.');
  }
  if (r.fallidos > 0) {
    console.log(`\n  ⚠ ${r.fallidos} libros fallaron y se saltaron. El resto sí entró;`);
    console.log('    el motivo de cada uno salió por la salida de error de arriba.');
  }
  console.log(`  Ebooks borrados ......... ${r.borrados}`);
  console.log(`  Ebooks retirados ........ ${r.retirados}  (tenían préstamos)`);
  // Los tags van aparte porque cuentan vínculos, no libros: no entran en la
  // suma de arriba. Y se dicen siempre que los haya —sobre todo los borrados—
  // porque una edición puede perder tags aunque su libro se omitiera por
  // huella, y entonces no aparecería en ningún otro renglón.
  if (r.tagsAgregados > 0 || r.tagsBorrados > 0) {
    console.log(`  Tags agregados .......... ${r.tagsAgregados}`);
    console.log(`  Tags borrados ........... ${r.tagsBorrados}  (los quitaste en Calibre)`);
  }
  if (r.bajasOmitidas > 0) {
    console.log(`\n  ⚠ ${r.bajasOmitidas} faltaban en Calibre y NO se dieron de baja.`);
    console.log('    O están prestados ahora, o la biblioteca encogió a menos de la');
    console.log('    mitad y se frenaron todas las bajas por si la ruta apunta a otra.');
  }
} catch (e) {
  // El caso más probable es la guarda de biblioteca vacía, que ya explica en
  // castellano que la ruta está mal o que el volumen no está montado.
  console.error(`\n✗ ${e instanceof Error ? e.message : e}`);
  process.exitCode = 1;
} finally {
  await cliente.end();
}
