import { fileURLToPath } from 'node:url';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  /*
    Compila los `.svelte` para poder RENDERIZARLOS en una prueba de unidad.

    Lo pidió una sola cosa y conviene saber cuál, porque es el criterio para
    agregar la siguiente: `actividad-frase-render.test.ts` comprueba que los
    trozos de una frase del muro —verbo, título enlazado, preposición, destino—
    salgan con espacio entre ellos. Eso no lo ve ni `svelte-check` ni una prueba
    sobre `fraseDe`: las piezas por separado son correctas y lo que falla es el
    ensamblado, que vive en la plantilla.

    Tampoco lo veía una prueba de punta a punta, y se intentó: en la base de E2E
    el muro tiene un solo renglón —una ráfaga sin título enlazado— así que la
    prueba pasaba sin llegar nunca a la unión que estaba rota.

    `hot: false` porque acá no hay navegador ni recarga: solo se compila para
    llamar a `render()` de `svelte/server`. Ningún otro fichero de la suite
    importa un `.svelte`, así que el resto no lo paga.
  */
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
    // `SMTP_HOST` vacío ANTES de leer el `.env` (dotenv no pisa lo que ya está):
    // ninguna prueba puede enviar correo, tenga el `.env` lo que tenga.
    env: { NODE_ENV: 'test', SMTP_HOST: '', NOMBRE_APP: '' },
    setupFiles: ['dotenv/config'],
    include: ['tests/**/*.test.ts'],
    exclude: ['tests/e2e/**'],
    fileParallelism: false
  }
});
