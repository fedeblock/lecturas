import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Los módulos de `src/lib/server` que importan los scripts se pueden importar
 * de verdad desde un script.
 *
 * No es lo mismo que se importen desde la aplicación. Los scripts corren con
 * Node a secas —sin Vite— y solo el hook de `scripts/lib/resolver-directorios.mjs`
 * les enseña a resolver lo que el código da por sentado: una extensión que falta,
 * un directorio con `index`, y el alias `$lib`.
 *
 * Existe porque el alias NO estaba contemplado, y eso convirtió en inimportable
 * cualquier módulo de servidor que lo usara. Pasaba desde antes con
 * `explorar/facetas` y nadie se enteró —ningún script lo importaba— y se volvió
 * urgente al traducir los mensajes del servidor: el catálogo vive en
 * `$lib/paraglide`, así que `admin/usuarios`, `perfil`, `calibre/sync` y los de
 * enriquecimiento lo iban a necesitar todos.
 *
 * El síntoma de que esto se rompa es de los caros: un cron que falla de noche,
 * o `npm run usuarios` que no arranca. Nada de eso lo ve `svelte-check` ni la
 * suite de la aplicación, porque ahí Vite resuelve todo.
 */

const RAIZ = new URL('../../', import.meta.url).pathname;

/**
 * TODOS los módulos de `src/lib/server`, no solo los que los scripts importan
 * hoy.
 *
 * La primera versión de esta prueba miraba los `import` de `scripts/*.ts`, y
 * pasaba con el hook roto: ninguno de esos módulos usaba `$lib` todavía. Una
 * guarda que empieza a servir cuando alguien escriba el import que falta no es
 * una guarda — es una que se estrena el día que ya no hace falta.
 *
 * El invariante correcto es más simple y se sostiene solo: el código de servidor
 * de esta aplicación se puede cargar con Node a secas. Ahí entran el alias, las
 * extensiones y los directorios con `index`, que es todo lo que el hook enseña.
 */
function modulosDeServidor(dir = join(RAIZ, 'src/lib/server')): string[] {
  const salida: string[] = [];
  for (const entrada of readdirSync(dir, { withFileTypes: true })) {
    const ruta = join(dir, entrada.name);
    if (entrada.isDirectory()) salida.push(...modulosDeServidor(ruta));
    else if (entrada.name.endsWith('.ts')) salida.push('.' + ruta.slice(RAIZ.length - 1));
  }
  return salida.sort();
}

describe('los scripts pueden importar lo que importan', () => {
  it('todo `src/lib/server` carga con Node a secas', () => {
    const modulos = modulosDeServidor();
    expect(modulos.length, 'no se encontró ningún módulo: ¿se movió `src/lib/server`?')
      .toBeGreaterThan(20);

    // Al menos uno tiene que usar el alias, o esta prueba no está probando lo
    // que dice: sin ninguno, pasaría con el hook sin la traducción de `$lib`.
    const conAlias = modulos.filter((r) =>
      readFileSync(join(RAIZ, r.slice(2)), 'utf8').includes("from '$lib/")
    );
    expect(conAlias.length, 'ningún módulo de servidor usa `$lib`: la prueba no cubre el alias')
      .toBeGreaterThan(0);

    // Un solo proceso con todos: lo que se prueba es la RESOLUCIÓN, y cargarlos
    // juntos ejercita el hook una vez por módulo igual que por separado.
    const guion = `Promise.all([${modulos.map((r) => `import(${JSON.stringify(r)})`).join(',')}])
      .then(() => process.exit(0))
      .catch((e) => { console.error(e?.code ?? '', e?.message ?? e); process.exit(1); });`;

    let salida = '';
    let fallo = false;
    try {
      execFileSync(
        process.execPath,
        [
          '--env-file-if-exists=.env',
          '--experimental-strip-types',
          '--import',
          './scripts/lib/registrar-hooks.mjs',
          '-e',
          guion
        ],
        { cwd: RAIZ, stdio: ['ignore', 'pipe', 'pipe'], timeout: 60_000 }
      );
    } catch (e) {
      fallo = true;
      const err = e as { stderr?: Buffer; stdout?: Buffer };
      salida = `${err.stderr?.toString() ?? ''}${err.stdout?.toString() ?? ''}`;
    }

    expect(fallo, `un módulo no se pudo importar desde un script:\n${salida}`).toBe(false);
  });

  it('un script escribe en inglés, aunque la aplicación hable castellano', () => {
    /*
      El registro se lee en inglés y la pantalla en el idioma de quien mira, y
      varios mensajes del dominio van a LOS DOS SITIOS: `sincronizarCalibre`, el
      enriquecimiento y la indexación se disparan desde un botón del
      administrador y también desde el cron, y las rutas pasan su `e.message` a
      la pantalla.

      Se resuelve en el arranque del script —`registrar-hooks.mjs` fuerza el
      idioma— y no volviendo literales esos mensajes, que le daría un error en
      inglés a quien usa la app en castellano.

      Esta prueba compara las dos salidas del MISMO mensaje. Si alguien quitara
      el forzado, la segunda saldría igual que la primera y esto se pondría rojo.
    */
    const guion = (conArranque: boolean) => [
      '--env-file-if-exists=.env',
      '--experimental-strip-types',
      ...(conArranque ? ['--import', './scripts/lib/registrar-hooks.mjs'] : []),
      '-e',
      `const { m } = await import('./src/lib/paraglide/messages.js');
       process.stdout.write(m.dom_localizacion_no_existe());`
    ];

    const decir = (conArranque: boolean) =>
      execFileSync(process.execPath, guion(conArranque), {
        cwd: RAIZ,
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: 60_000
      }).toString().trim();

    const enScript = decir(true);
    const sinArranque = decir(false);

    expect(sinArranque, 'sin forzar, el idioma de origen es el castellano')
      .toBe('No existe esa localización.');
    expect(enScript, 'el arranque de los scripts no puso el idioma en inglés')
      .toBe("That place doesn't exist.");
  });
});
