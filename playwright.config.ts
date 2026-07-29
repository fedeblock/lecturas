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
  use: { baseURL: `http://localhost:${PUERTO_E2E}` },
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
