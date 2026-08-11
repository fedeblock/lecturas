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

/**
 * La marca con la que un archivo dice «lo mío ya está resuelto, no lo cuentes».
 *
 * Hace falta porque este contador NO SABE DE IDIOMAS: cuenta literales, y no
 * distingue «Network unavailable.» de «Red no disponible.». Los módulos cuyos
 * mensajes van solo al registro están en inglés A PROPÓSITO —ver el spec— y sin
 * esta marca seguirían saliendo en la lista como si faltaran, que es la cuarta
 * forma en que este script ha mentido.
 *
 * Es una marca por archivo y no una lista acá adentro: la razón vive donde vive
 * la decisión, y un archivo que se mueva se la lleva puesta.
 */
const MARCA = 'i18n-resuelto:';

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
  /\.[a-z]{2,4}$/, // termina en extensión de archivo
  /^[A-Z0-9_]+$/, // `DELETE`, `POST`, `TANDA_MAXIMA`: verbos y constantes
  /^\(.*\)$/ // `(min-width: 60rem)`, `(prefers-color-scheme: dark)`
];

/*
  Lo que sigue colándose, y por qué se deja: nombres de tecla del DOM
  (`ArrowLeft`, `Escape`), claves de `localStorage` y listas de selectores CSS.
  Son una veintena en todo `src/` y filtrarlas pedía reglas cada vez más
  específicas, que es como se empieza a esconder texto de verdad. El número
  orienta; la lista de archivos es lo que se usa, y `--ver` la muestra.
*/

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
  // El estilo se va entero, con sus comentarios adentro. El script se limpia
  // como JavaScript. La plantilla solo pierde sus comentarios HTML.
  let script = '';
  let plantilla = '';
  if (esSvelte) {
    const sinEstilo = texto.replace(/<style>[\s\S]*?<\/style>/g, '');
    const hallado = /<script[^>]*>[\s\S]*?<\/script>/.exec(sinEstilo);
    script = hallado ? sinComentariosJs(hallado[0]) : '';
    plantilla = sinEstilo
      .replace(/<script[^>]*>[\s\S]*?<\/script>/g, '')
      .replace(/<!--[\s\S]*?-->/g, '');
  } else {
    script = sinComentariosJs(texto);
  }

  const salida = new Set();

  for (const [, , valor] of `${script}\n${plantilla}`.matchAll(
    /\b(aria-label|placeholder|title|alt)="([^"{}]+)"/g
  )) {
    if (esTexto(valor)) salida.add(valor.trim());
  }

  /*
    Los nodos de texto se buscan SOLO en la plantilla, y esa separación también se
    ganó a pulso: corriendo esta regla sobre el bloque `<script>`, los genéricos de
    TypeScript —`$state<HTMLElement | null>(null)`— parecen texto entre etiquetas,
    porque `>` y `<` son los mismos caracteres. El lector salía con 50 cadenas
    pendientes estando entero traducido, que es la misma forma de dejar de mirar el
    número: mentir de más.
  */
  for (const [, crudo] of plantilla.matchAll(/>([^<>{}]+)</g)) {
    const limpio = crudo.replace(/\s+/g, ' ').trim();
    // Dos letras seguidas: descarta separadores como «·» y las flechas.
    if (limpio.length > 1 && /[A-Za-zÁÉÍÓÚÑáéíóúñ]{2}/.test(limpio) && esTexto(limpio)) {
      salida.add(limpio);
    }
  }

  for (const [, comilla] of `${script}\n${plantilla}`.matchAll(/'([^'\n]{4,})'/g)) {
    if (/[A-Za-zÁÉÍÓÚÑáéíóúñ]{3}/.test(comilla) && esTexto(comilla)) salida.add(comilla);
  }

  return salida;
}

const pendientes = [];
const resueltos = [];
let total = 0;

for (const ruta of archivos(RAIZ)) {
  const fuente = readFileSync(ruta, 'utf8');
  if (fuente.includes(MARCA)) { resueltos.push(relative(RAIZ, ruta)); continue; }
  const cadenas = cadenasDe(fuente, ruta.endsWith('.svelte'));
  if (cadenas.size === 0) continue;
  pendientes.push([relative(RAIZ, ruta), cadenas.size]);
  total += cadenas.size;
}

pendientes.sort((a, b) => b[1] - a[1]);

console.log(`${pendientes.length} archivos con castellano incrustado, ~${total} cadenas.`);
if (resueltos.length > 0) {
  console.log(`(${resueltos.length} archivos marcados como resueltos, sin contar)`);
}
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
