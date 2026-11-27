import { defineConfig } from '@playwright/test';
import { resolve } from 'node:path';
import base from './playwright.config';
process.env.OPDS_E2E = '1';
const puerto = Number(process.env.PLAYWRIGHT_PORT ?? '4179');
export default defineConfig({
  ...base,
  testMatch: /opds.*\.spec\.ts/,
  projects: [{ name: 'opds' }],
  workers: 1,
  use: { ...base.use, baseURL: `http://localhost:${puerto}`, channel: process.env.PLAYWRIGHT_CHANNEL },
  webServer: {
    ...base.webServer as object,
    command: `npm run build && npm run preview -- --port ${puerto}`,
    port: puerto,
    reuseExistingServer: false,
    env: { ...((base.webServer as {env:Record<string,string>}).env), ORIGIN: `http://localhost:${puerto}`, CALIBRE_LIBRARY_PATH: resolve('.cache/opds-e2e/calibre'), PORTADAS_CACHE_PATH: resolve('.cache/opds-e2e/portadas') }
  }
});
