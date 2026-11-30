import 'dotenv/config';
import { defineConfig } from '@playwright/test';

const DATABASE_URL_E2E = process.env.DATABASE_URL_E2E;
const PUERTO_E2E = Number(process.env.PLAYWRIGHT_PORT ?? '4173');
if (!DATABASE_URL_E2E) {
  throw new Error('Falta DATABASE_URL_E2E: agregala a .env (ver .env.example).');
}

export default defineConfig({
  testDir: 'tests/e2e',
  // globalSetup recrea lecturas_e2e, la migra y la siembra antes de correr
  // nada. Corre en el mismo proceso de Playwright, no en el del webServer.
  globalSetup: './tests/e2e/global-setup.ts',
  use: {
    baseURL: `http://localhost:${PUERTO_E2E}`,
    /*
      El idioma del navegador, FIJADO, y no es cosmética.

      Desde que la app tiene dos idiomas, la cadena de estrategias mira
      `Accept-Language` para cualquier pedido sin cuenta —o con la columna
      `usuario.idioma` en nulo, que es el valor de arranque y el que tiene la
      cuenta sembrada—. Chromium arranca en `en-US`, así que sin esta línea toda
      esta suite recibiría la app en inglés y cada aserción de texto en
      castellano se caería. No por un defecto: por la configuración del
      navegador de prueba.

      Se fija `es` para probar el castellano general de la interfaz, con tuteo
      neutro. `$lib/formatos` usa la misma etiqueta para cifras y fechas.

      Si algún día hay pruebas del idioma en sí, van en un proyecto aparte con
      su propio `locale`, no cambiando éste.
    */
    locale: 'es'
  },
  /*
    Dos proyectos, y la única diferencia es el idioma del navegador.

    `castellano` corre todo lo demás con `es-AR`, que es lo que la suite venía
    dando por sentado. `navegador-en-ingles` corre un archivo solo, el que
    comprueba que un navegador en inglés recibe la app en inglés — y eso NO se
    puede comprobar dentro del otro proyecto, porque el idioma del navegador se
    fija al crear el contexto.

    Es la única prueba que recorre la cadena de estrategias de verdad, de punta a
    punta: las de unidad usan `overwriteGetLocale`, que reemplaza la función y se
    saltea la cadena entera, y la de integración llama a
    `extractLocaleFromRequestAsync` sin pasar por el middleware. Sin este
    proyecto, tres cosas de las que depende el diseño quedaban sin ejercitar: el
    `AsyncLocalStorage` que hace que `m.*()` acierte dentro de un `load`, el
    reemplazo de `%lang%` —un `.replace` sobre un trozo sin el marcador no falla,
    no hace nada— y que `hooks.client.ts` registre su estrategia antes de la
    primera lectura del cliente.
  */
  projects: [
    {
      name: 'castellano',
      testIgnore: [/idioma-en-ingles\.spec\.ts/, /opds\.spec\.ts/]
    },
    {
      name: 'navegador-en-ingles',
      testMatch: /idioma-en-ingles\.spec\.ts/,
      use: { locale: 'en-US' }
    }
  ],
  webServer: {
    command: `npm run build && npm run preview -- --port ${PUERTO_E2E}`,
    port: PUERTO_E2E,
    // false a propósito: un servidor reutilizado de una corrida anterior
    // tendría abierta la conexión a la lecturas_e2e VIEJA (la que este mismo
    // globalSetup está a punto de borrar y recrear), y serviría con código
    // viejo además. Con reuseExistingServer:true correction 2 dejaría de
    // cumplirse en la práctica.
    reuseExistingServer: false,
    env: {
      ...process.env,
      // Que el `.env` de quien desarrolla no llegue al servidor bajo prueba: el
      // de ejemplo trae el ORIGIN de una instalación, en otro puerto.
      ORIGIN: `http://localhost:${PUERTO_E2E}`,
      // Aunque el `.env` tenga SMTP de verdad: las pruebas no envían correo.
      SMTP_HOST: '',
      // Las pruebas esperan el nombre por defecto, tenga el `.env` lo que tenga.
      NOMBRE_APP: '',
      // El servidor bajo prueba tiene que escribir en la misma base que
      // sembró globalSetup — nunca en DATABASE_URL (dev) ni en
      // DATABASE_URL_TEST (la de vitest, que además se pisaría con esta).
      DATABASE_URL: DATABASE_URL_E2E,
      // `npm run preview` no fija NODE_ENV; si el shell donde corre esto ya
      // trae NODE_ENV=test heredado, src/lib/server/db elegiría
      // DATABASE_URL_TEST en vez de DATABASE_URL. Fijarlo acá lo hace
      // determinístico en vez de depender del entorno de quien lo ejecuta.
      NODE_ENV: 'production',
      // Sin esto la suite sale a Goodreads de verdad. La recepción se consulta
      // desde `load`, en el servidor, así que `context.route` de Playwright no
      // la intercepta: cualquier obra que una prueba cree al vuelo —Rayuela, en
      // flujos.spec.ts— dispara una petición a un tercero, y la prueba pasa
      // igual porque la promesa viaja sin await. Se comprobó mirando
      // `goodreads_obra` después de una corrida: había una cuarta fila que
      // sembrar.ts no había puesto.
      //
      // Con la bandera se sirve solo lo cacheado, que es lo que sembrar.ts
      // deja preparado para las pruebas que sí miran el bloque.
      GOODREADS_DESACTIVADO: '1'
    }
  }
});
