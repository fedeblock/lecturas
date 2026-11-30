import { nombreApp } from '$lib/server/nombre';
import type { RequestHandler } from './$types';

/**
 * El manifiesto del teléfono. Es una ruta y no un fichero fijo porque lleva el
 * nombre de la instalación. Pública: el navegador lo pide sin credenciales.
 */
export const GET: RequestHandler = () => {
  const nombre = nombreApp();
  return new Response(
    JSON.stringify({
      name: nombre,
      short_name: nombre,
      start_url: '/',
      display: 'standalone',
      background_color: '#faf7f2',
      theme_color: '#3d3226',
      lang: 'es',
      icons: [
        { src: '/icono-192.png', sizes: '192x192', type: 'image/png' },
        { src: '/icono-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' }
      ]
    }),
    { headers: { 'content-type': 'application/manifest+json' } }
  );
};
