import postgres from 'postgres';
import {
  gruposDuplicados, planFusion, aplicarFusion, type FilaLectura
} from './lib/fusionar-lecturas.ts';

/**
 * Funde en una sola vuelta las lecturas duplicadas de un mismo libro.
 *
 * `marcarEstado` bifurcaba: si la última lectura estaba cerrada y se pedía otro
 * estado, insertaba una fila nueva. Así, corregirse un «Terminado» equivocado
 * pasando por «Leyendo» dejaba DOS filas «terminado» del mismo libro para la
 * misma persona, y «Terminado este año» —que cuenta vueltas de lectura, no
 * títulos, y hace bien— lo mostraba dos veces. Pasó dos veces en producción.
 *
 * El motor ya no bifurca: los tres botones corrigen y releer es un botón
 * aparte. Esto limpia lo que quedó de antes.
 *
 * DOS MODOS, y la diferencia importa (ver `lib/fusionar-lecturas.ts`):
 *
 *   --solo-abiertas   Funde únicamente las lecturas ABIERTAS de cada libro y no
 *                     toca las cerradas. Es lo único que hace falta para que
 *                     `0028_lectura-abierta-unica` pueda crear su índice, y es
 *                     inocuo con las relecturas. Este es el que corre el
 *                     despliegue, en cada despliegue.
 *
 *   (sin bandera)     Funde TODAS las filas de cada libro en una. Es la limpieza
 *                     histórica de lo que dejó el defecto: se mira a ojo y se
 *                     corre una vez. NO puede ser un paso automático — una
 *                     relectura legítima también son dos filas, y fundirla
 *                     borraría la vuelta que «Releer» promete guardar.
 *
 * NO ESCRIBE salvo que se le pase `--aplicar`. Sin esa bandera informa qué haría
 * con cada grupo y termina. Es reejecutable.
 *
 * SE CONECTA SOLO, sin pasar por `src/lib/server/db`, por la misma razón que
 * `limpiar-descripciones-goodreads.ts`: tiene que poder correr DENTRO del
 * contenedor de producción, donde un import de directorio no resuelve.
 *
 * La vez anterior esto se reparó a mano, en una transacción que no quedó en
 * ninguna parte. Por eso ahora es un fichero, y por eso la lógica tiene test.
 */

const aplicar = process.argv.includes('--aplicar');
const soloAbiertas = process.argv.includes('--solo-abiertas');

const url = process.env.DATABASE_URL;
if (!url) throw new Error('Falta DATABASE_URL.');

const sql = postgres(url, { max: 1 });

const grupos = await gruposDuplicados(sql, soloAbiertas);
const alcance = soloAbiertas ? 'lecturas abiertas duplicadas' : 'libros con lecturas duplicadas';

if (grupos.length === 0) {
  console.log(`Nada que reparar: no hay ${alcance}.`);
  await sql.end();
  process.exit(0);
}

const fecha = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : '—');
const linea = (f: FilaLectura, viva: boolean) =>
  `  ${viva ? '→' : ' '} ${f.id}: ${f.estado.padEnd(10)} ini=${fecha(f.inicio)} fin=${fecha(f.fin)}` +
  ` pct=${String(f.progreso_pct).padStart(3)}` +
  (f.notas > 0 ? ` notas=${f.notas}` : '');

console.log(
  aplicar
    ? `Fundiendo ${grupos.length} grupos — ${alcance}.\n`
    : `REVISIÓN, no se escribe nada. ${grupos.length} grupos — ${alcance}.\n` +
      `Volvé a correrlo con --aplicar cuando el informe te cierre.\n`
);

let fundidos = 0;
let notasMovidas = 0;

for (const grupo of grupos) {
  const f = planFusion(grupo);

  console.log(`usuario ${f.viva.usuario_id}, edición ${f.viva.edicion_id} — ${grupo.length} filas`);
  for (const fila of grupo) console.log(linea(fila, fila.id === f.viva.id));
  console.log(
    `    queda ${f.viva.id}: ${f.viva.estado} ini=${fecha(f.inicio)} fin=${fecha(f.fin)}` +
    ` pct=${f.progreso}` +
    (f.notas > 0 ? `, con sus ${f.notas} nota${f.notas === 1 ? '' : 's'}` : '')
  );
  // Vale la pena mirarlo a ojo: una vuelta sin empezar que arrastra notas es la
  // huella de un botón apretado sin querer, no de una relectura. La valoración
  // ya no entra en la cuenta — desde la 0031 vive en `resena`, colgada de la
  // obra, y ninguna fusión de lecturas la toca.
  if (f.viva.estado === 'pendiente' && f.notas > 0) {
    console.log('    ⚠ queda «pendiente» pero el grupo tenía notas: revisalo.');
  }
  console.log('');

  if (!aplicar) continue;

  // El contador se suma DESPUÉS de que la transacción cerró bien: si algo falla,
  // el proceso muere sin haber contado un movimiento que no ocurrió.
  const movidas = await aplicarFusion(sql, f);
  notasMovidas += movidas;
  fundidos += 1;
}

console.log(
  aplicar
    ? `Listo: ${fundidos} grupos fundidos` +
      (notasMovidas > 0 ? `, ${notasMovidas} notas repuntadas a la lectura que queda.` : '.')
    : 'Fin de la revisión. No se escribió nada.'
);

await sql.end();
