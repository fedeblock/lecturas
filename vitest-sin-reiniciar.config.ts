import { defineConfig } from 'vitest/config';
import base from './vitest.config';

/**
 * La configuración normal, pero SIN el `globalSetup` que borra y recrea la base
 * en cada corrida.
 *
 * Sirve para trabajar contra datos ya cargados —la indexación semántica sobre un
 * catálogo real, por ejemplo— donde volver a sembrar cuesta más que la prueba.
 * Se usa a mano con `npm run test:semantica`, nunca en la suite completa: `npm
 * test` sí reinicia, y esa es la que da la respuesta fiable.
 *
 * DERIVA de `vitest.config.ts` en vez de copiarla, y eso es el punto. Antes era
 * una copia, y se separó sin que nadie se enterara: cuando i18n metió
 * `$lib/paraglide/messages.js` en los módulos de servidor, la copia se quedó sin
 * el alias `$lib` y `npm run test:semantica` empezó a fallar a la carga en siete
 * suites. Como se corre a mano y no en CI, el fallo no lo vio nadie.
 *
 * Vivía además en `.superpowers/`, que dejó de versionarse al publicar el
 * repositorio: el script apuntaba a un fichero que quien clonara no iba a tener.
 * Es configuración de pruebas del proyecto, así que vive con el proyecto.
 */
export default defineConfig({
  ...base,
  test: {
    ...base.test,
    // Lo único que cambia. `undefined` y no omitido: el spread de arriba ya trajo
    // el valor de la base, y omitir la clave lo dejaría puesto.
    globalSetup: undefined,
    // Para que ninguna prueba vacíe las tablas de datos cargados a propósito.
    env: { ...base.test?.env, SIN_REINICIAR: '1' }
  }
});
