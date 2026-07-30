import { redirect } from '@sveltejs/kit';
import { cambiarTema } from '$lib/server/perfil';
import type { RequestHandler } from './$types';

/**
 * Cambia la paleta de la cuenta y vuelve a donde se pidió.
 *
 * Vive en su propio endpoint y no como acción de una página porque el selector
 * aparece en DOS sitios —el inicio y «Tu cuenta»— y duplicar la acción es
 * duplicar la validación.
 *
 * Termina en un 303 por la misma razón que antes: `hooks.server.ts` carga
 * `locals.usuario` al ARRANCAR la petición, o sea antes de que esto toque la
 * base, y es de ahí de donde `transformPageChunk` saca el `data-tema` del
 * `<html>`. Devolviendo HTML desde el POST, el documento saldría con el tema
 * viejo — comprobado mirando el cuerpo de la respuesta, el atributo venía vacío.
 * Con la redirección el navegador pide de nuevo, el hook relee la cuenta y la
 * paleta ya viene puesta.
 */
export const POST: RequestHandler = async ({ request, locals }) => {
  // La sesión ya la exige `hooks.server.ts` para toda ruta que no sea pública.
  if (!locals.usuario) redirect(303, '/entrar');

  const datos = await request.formData();
  await cambiarTema(locals.usuario.id, String(datos.get('tema') ?? ''));

  // A dónde volver. Se exige una ruta LOCAL: sin esta comprobación, un formulario
  // fabricado con `volver=https://otro-sitio` convertiría este endpoint en un
  // redirector abierto. `//` se descarta aparte porque `//host` es una URL
  // relativa al protocolo y el navegador la trata como externa.
  const pedido = String(datos.get('volver') ?? '/');
  const destino = pedido.startsWith('/') && !pedido.startsWith('//') ? pedido : '/';

  redirect(303, destino);
};
