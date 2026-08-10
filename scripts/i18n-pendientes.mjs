/**
 * Cuánto falta para que no quede castellano incrustado en `src/`.
 *
 * CONTADOR, NO BARRERA. Con más de mil mensajes por mover, un chequeo que falla
 * desde el primer commit se termina desactivando y deja de mirarse. Sale con
 * código 0 siempre. Pasa a ser barrera cuando el barrido termine.
 *
 * Busca TEXTO VISIBLE, no acentos. La primera versión de este script contaba
 * líneas con acento y se perdía «Al azar», «obras», «ebooks», «Guardar» y
 * «Prestar» —cadenas sin un solo acento— así que decía «hecho» de pantallas que
 * seguían medio en castellano. Se descubrió mirando una captura, no leyendo el
 * número.
 *
 * Lo que mira ahora:
 *
 *  - Nodos de texto entre etiquetas, sin llaves de Svelte.
 *  - Atributos que una persona lee: `aria-label`, `placeholder`, `title`, `alt`.
 *  - Literales entrecomillados dentro de expresiones y de `.ts`.
 *
 * Sigue siendo una aproximación por dos lados. Sobrecuenta: este código nombra
 * sus cosas en castellano, así que algún literal que cuenta es un identificador
 * y no texto de interfaz. Y subcuenta lo que se arma por concatenación. El
 * número orienta; la lista de archivos es lo que se usa.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const RAIZ = new URL('../src/', import.meta.url).pathname;

// Lo generado por Paraglide no se cuenta: los mensajes en castellano viven ahí
// a propósito, es el catálogo compilado.
const FUERA = new Set(['paraglide']);

// Lo que no es texto para nadie.
//
// Las dos primeras reglas se ganaron a pulso: sin ellas el contador marcaba 28
// cadenas en `+layout.svelte`, que está migrado entero, y las 28 eran rutas
// (`/prestamos`) y especificadores de módulo (`@fontsource/...`). Un contador
// que grita sobre archivos limpios se deja de mirar igual que uno que calla.
const NO_ES_TEXTO = [
  // Una sola palabra en MINÚSCULA: una clave, una clase, un `camelCase`.
  //
  // Sin bandera `i`, y el detalle importa: con ella esta regla se llevaba
  // puestas «Guardar», «Prestar», «Título» y «Formato» —botones y etiquetas de
  // verdad, capitalizados y sin un solo acento— y el contador daba por limpias
  // pantallas llenas de ellos. Es el mismo error que tenía la versión que
  // buscaba acentos, cometido otra vez con otra forma.
  /^[a-z0-9_-]+$/,
  /[/\\]/, // cualquier ruta o especificador de módulo
  /^[@$.#]/, // `@fontsource`, `$lib`, `./algo`, `#ancla`
  /\.[a-z]{2,4}$/ // termina en extensión de archivo
];

const esTexto = (s) => !NO_ES_TEXTO.some((r) => r.test(s.trim()));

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

/** Comentarios de JavaScript fuera, para no confundirlos con texto. */
const sinComentariosJs = (s) =>
  s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

/**
 * Las cadenas candidatas de un archivo, sin repetir.
 *
 * Los comentarios se quitan POR ZONA y no de una pasada sobre el archivo entero,
 * y esa separación se ganó a pulso: aplicar el regex de comentarios de bloque a
 * todo un `.svelte` encuentra un `/*` en el marcado y corre hasta el `*` `/`
 * siguiente, cientos de líneas más abajo, llevándose plantilla por delante. En
 * la ficha de obra se comió el bloque «Tu lectura» entero y el contador la daba
 * por limpia mientras la pantalla mostraba castellano.
 */
function cadenasDe(texto, esSvelte) {
  let t;
  if (esSvelte) {
    // El estilo se va entero, con sus comentarios adentro. El script se limpia
    // como JavaScript. La plantilla solo pierde sus comentarios HTML.
    const sinEstilo = texto.replace(/<style>[\s\S]*?<\/style>/g, '');
    const script = /<script[^>]*>[\s\S]*?<\/script>/.exec(sinEstilo);
    const plantilla = sinEstilo.replace(/<script[^>]*>[\s\S]*?<\/script>/g, '');
    t = (script ? sinComentariosJs(script[0]) : '') + '\n' +
      plantilla.replace(/<!--[\s\S]*?-->/g, '');
  } else {
    t = sinComentariosJs(texto);
  }

  const salida = new Set();

  for (const [, , valor] of t.matchAll(/\b(aria-label|placeholder|title|alt)="([^"{}]+)"/g)) {
    if (esTexto(valor)) salida.add(valor.trim());
  }

  if (esSvelte) {
    for (const [, crudo] of t.matchAll(/>([^<>{}]+)</g)) {
      const limpio = crudo.replace(/\s+/g, ' ').trim();
      // Dos letras seguidas: descarta separadores como «·» y las flechas.
      if (limpio.length > 1 && /[A-Za-zÁÉÍÓÚÑáéíóúñ]{2}/.test(limpio) && esTexto(limpio))
        salida.add(limpio);
    }
  }

  for (const [, comilla] of t.matchAll(/'([^'\n]{4,})'/g)) {
    if (/[A-Za-zÁÉÍÓÚÑáéíóúñ]{3}/.test(comilla) && esTexto(comilla)) salida.add(comilla);
  }

  return salida;
}

const pendientes = [];
let total = 0;

for (const ruta of archivos(RAIZ)) {
  const cadenas = cadenasDe(readFileSync(ruta, 'utf8'), ruta.endsWith('.svelte'));
  if (cadenas.size === 0) continue;
  pendientes.push([relative(RAIZ, ruta), cadenas.size]);
  total += cadenas.size;
}

pendientes.sort((a, b) => b[1] - a[1]);

console.log(`${pendientes.length} archivos con castellano incrustado, ~${total} cadenas.`);
console.log('');
for (const [ruta, n] of pendientes.slice(0, 20)) {
  console.log(`  ${String(n).padStart(4)}  ${ruta}`);
}
if (pendientes.length > 20) console.log(`  … y ${pendientes.length - 20} archivos más.`);
console.log('');
console.log('Para ver las cadenas de un archivo:');
console.log('  node scripts/i18n-pendientes.mjs --ver <ruta>');

// `--ver` imprime las cadenas de un archivo, que es lo que se necesita para
// migrarlo: el número de arriba dice cuánto falta, no qué falta.
const i = process.argv.indexOf('--ver');
if (i !== -1 && process.argv[i + 1]) {
  const ruta = process.argv[i + 1];
  console.log('');
  for (const c of [...cadenasDe(readFileSync(ruta, 'utf8'), ruta.endsWith('.svelte'))].sort()) {
    console.log('  ' + c);
  }
}
