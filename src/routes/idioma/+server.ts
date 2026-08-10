import { redirect } from '@sveltejs/kit';
import { cambiarIdioma } from '$lib/server/perfil';
import { destinoLocal } from '$lib/server/volver';
import type { RequestHandler } from './$types';

/**
 * Cambia el idioma de la interfaz y vuelve a donde se pidió.
 *
 * Calcado del endpoint del tema, y por el mismo motivo: termina en un 303 porque
 * `hooks.server.ts` carga `locals.usuario` al ARRANCAR la petición —o sea antes
 * de que esto toque la base— y de ahí sale el idioma que la estrategia
 * `custom-usuario` va a leer. Devolviendo HTML desde el POST, la página saldría
 * en el idioma viejo. Con la redirección el navegador pide de nuevo, el hook
 * relee la cuenta y el idioma ya viene puesto.
 *
 * Endpoint propio y no acción de `/perfil` porque el selector va a aparecer en
 * más de un sitio, igual que el del tema.
 */
export const POST: RequestHandler = async ({ request, locals }) => {
  // La sesión ya la exige `hooks.server.ts` para toda ruta que no sea pública.
  if (!locals.usuario) redirect(303, '/entrar');

  const datos = await request.formData();
  await cambiarIdioma(locals.usuario.id, String(datos.get('idioma') ?? ''));

  redirect(303, destinoLocal(String(datos.get('volver') ?? '/')));
};
