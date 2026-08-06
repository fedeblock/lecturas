import { fileURLToPath } from 'node:url';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [svelte({ hot: false })],
  // `$lib` lo resuelve SvelteKit, y vitest corre sin el plugin de SvelteKit.
  // Sin este alias, una prueba que importe un `+page.server.ts` —que sí usa
  // `$lib`— falla al cargar el módulo, y las guardas de una ruta se quedan sin
  // probar. Los ficheros de `src/lib` se siguen importando por ruta relativa
  // en el resto de la suite; esto es solo para lo que entra por una ruta.
  resolve: {
    alias: { $lib: fileURLToPath(new URL('./src/lib', import.meta.url)) }
  },
  test: {
    globalSetup: ['./scripts/preparar-test-db.ts'],
    env: { NODE_ENV: 'test' },
    setupFiles: ['dotenv/config'],
    include: ['tests/**/*.test.ts'],
    exclude: ['tests/e2e/**'],
    fileParallelism: false
  }
});
