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
  // redirector abierto.
  //
  // Hay que descartar DOS formas de escribir un destino externo con una sola barra
  // inicial, y la comprobación original solo tapaba la primera:
  //
  //   - `//host` es una URL relativa al protocolo, y el navegador la trata como
  //     externa.
  //   - `/\host` también: el parseo de URL de WHATWG trata la contrabarra como una
  //     barra para los esquemas especiales, así que pasa al estado de autoridad
  //     igual. Comprobado con Node — `new URL('/\\evil.com', 'https://servidor:3000/')`
  //     da `https://evil.com/`. Es el mismo agujero escrito distinto.
  //
  // Llegar acá exige sesión válida y pasar la comprobación de mismo origen de
  // SvelteKit, así que no era explotable desde la página de un tercero. Era una
  // guarda incompleta respecto de lo que ella misma dice hacer.
  const pedido = String(datos.get('volver') ?? '/');
  const externo = /^[/\\]{2}/.test(pedido);
  const destino = pedido.startsWith('/') && !externo ? pedido : '/';

  redirect(303, destino);
};
