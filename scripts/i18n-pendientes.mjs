/**
 * Cuánto falta para que no quede castellano incrustado en `src/`.
 *
 * CONTADOR, NO BARRERA. Con más de mil mensajes por mover, un chequeo que falla
 * desde el primer commit se termina desactivando y deja de mirarse. Sale con
 * código 0 siempre. Pasa a ser barrera cuando el barrido termine.
 *
 * Y es una APROXIMACIÓN, con dos sesgos que conviene tener presentes al leer el
 * número:
 *
 *  - Descuenta comentarios, pero no distingue una cadena visible de un
 *    identificador en castellano. Este código nombra sus cosas en castellano
 *    —`rotuloCorto`, `añadido`— así que algo de lo que cuenta no es texto de
 *    interfaz.
 *  - Busca acentos, ñ y signos de apertura. Una cadena como «Al azar» no lleva
 *    ninguno y no la ve.
 *
 * El segundo sesgo pesa más que el primero: el número es un PISO. Contando a
 * mano `Explorar.svelte` salieron 23 cadenas donde esto detecta 10.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const RAIZ = new URL('../src/', import.meta.url).pathname;
const ACENTO = /[áéíóúñ¿¡ÁÉÍÓÚÑ]/;

// Lo generado por Paraglide no se cuenta: los mensajes en castellano viven ahí
// a propósito, es el catálogo compilado.
const FUERA = new Set(['paraglide']);

function archivos(dir) {
  const salida = [];
  for (const entrada of readdirSync(dir)) {
    if (FUERA.has(entrada)) continue;
    const ruta = join(dir, entrada);
    if (statSync(ruta).isDirectory()) salida.push(...archivos(ruta));
    else if (/\.(svelte|ts)$/.test(entrada)) salida.push(ruta);
  }
  return salida;
}

function sinComentarios(texto) {
  return texto
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');
}

const pendientes = [];
let total = 0;

for (const ruta of archivos(RAIZ)) {
  const lineas = sinComentarios(readFileSync(ruta, 'utf8'))
    .split('\n')
    .filter((l) => ACENTO.test(l)).length;
  if (lineas === 0) continue;
  pendientes.push([relative(RAIZ, ruta), lineas]);
  total += lineas;
}

pendientes.sort((a, b) => b[1] - a[1]);

console.log(`${pendientes.length} archivos con castellano incrustado, ${total} líneas (piso).`);
console.log('');
for (const [ruta, n] of pendientes.slice(0, 15)) {
  console.log(`  ${String(n).padStart(4)}  ${ruta}`);
}
if (pendientes.length > 15) console.log(`  … y ${pendientes.length - 15} archivos más.`);
