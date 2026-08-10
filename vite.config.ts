import adapter from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';
import { paraglideVitePlugin } from '@inlang/paraglide-js';
import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
	// `src/lib/server/db/index.ts` lee `process.env.DATABASE_URL` directamente,
	// porque también lo usan los tests y los scripts del contenedor, donde no
	// existe el runtime de SvelteKit. Vite no vuelca el `.env` en `process.env`
	// por su cuenta (solo expone las variables `VITE_*` al cliente), así que sin
	// esto `npm run dev` arranca y se cae en la primera petición.
	//
	// Nunca pisa una variable que ya venga del entorno: en el contenedor las pone
	// docker-compose y no hay `.env` (está en .dockerignore), y durante el build
	// de la imagen el Dockerfile pasa un DATABASE_URL de mentira que debe
	// sobrevivir a esta línea.
	for (const [clave, valor] of Object.entries(loadEnv(mode, process.cwd(), ''))) {
		if (process.env[clave] === undefined) process.env[clave] = valor;
	}

	return {
		server: {
			// Vite rechaza con 403 cualquier petición cuyo `Host` no reconozca, y
			// eso incluye el nombre del tailnet: probar en un teléfono a través de
			// `tailscale serve` devolvía «Blocked request».
			//
			// Solo `.ts.net`, y solo en desarrollo: la comprobación existe para que
			// una web cualquiera no pueda hablarle a tu servidor de desarrollo por
			// DNS rebinding, así que se abre lo justo. La cámara del escáner
			// necesita contexto seguro (HTTPS o localhost), y el tailnet es la
			// única forma de tenerlo en un móvil sin montar certificados a mano.
			allowedHosts: ['.ts.net']
		},
		plugins: [
			// El idioma se resuelve en el servidor y ninguna estrategia mira la URL:
			// la app entera está detrás de sesión, así que el idioma en el path no
			// compra ni SEO ni enlaces compartibles, y obligaría a tocar cada href.
			//
			// `custom-usuario` lee `usuario.idioma` de la base —ver `hooks.server.ts`—
			// y devuelve `undefined` cuando la columna está en nulo, que es lo que
			// hace avanzar la cadena hasta `preferredLanguage`. Nulo significa
			// «seguí al navegador», igual que `tema: 'sistema'` para la paleta.
			// OJO: la cadena está repetida en el script `i18n:compilar` de
			// package.json, que es el que corre en `prepare` para que `vitest` y
			// `svelte-check` encuentren los mensajes sin levantar Vite. Paraglide no
			// tiene un archivo de configuración compartido para esto, y si las dos
			// listas se separan la app compila la cadena del último que haya
			// corrido. Se cambian juntas.
			paraglideVitePlugin({
				project: './project.inlang',
				outdir: './src/lib/paraglide',
				emitTsDeclarations: true,
				strategy: ['custom-usuario', 'preferredLanguage', 'baseLocale']
			}),
			sveltekit({
				compilerOptions: {
					// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
					runes: ({ filename }) =>
						filename.split(/[/\\]/).includes('node_modules') ? undefined : true
				},

				// adapter-node: el despliegue es un contenedor Docker propio (Task 16),
				// no una plataforma serverless — adapter-auto no aplica acá.
				// See https://svelte.dev/docs/kit/adapters for more information about adapters.
				adapter: adapter()
			})
		]
	};
});
