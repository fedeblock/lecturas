/**
 * A dónde vuelve un endpoint que recibe un destino por formulario.
 *
 * Se exige una ruta LOCAL: sin esta comprobación, un formulario fabricado con
 * `volver=https://otro-sitio` convertiría el endpoint en un redirector abierto.
 *
 * Hay que descartar DOS formas de escribir un destino externo con una sola barra
 * inicial, y la comprobación original solo tapaba la primera:
 *
 *   - `//host` es una URL relativa al protocolo, y el navegador la trata como
 *     externa.
 *   - `/\host` también: el parseo de URL de WHATWG trata la contrabarra como una
 *     barra para los esquemas especiales, así que pasa al estado de autoridad
 *     igual. Comprobado con Node — `new URL('/\\evil.com', 'https://servidor:3000/')`
 *     da `https://evil.com/`. Es el mismo agujero escrito distinto.
 *
 * Llegar a los endpoints que la usan exige sesión válida y pasar la comprobación
 * de mismo origen de SvelteKit, así que no era explotable desde la página de un
 * tercero. Era una guarda incompleta respecto de lo que ella misma decía hacer.
 *
 * Vive acá desde que hay DOS selectores que vuelven a donde se los pulsó —tema e
 * idioma—. Estaba escrita en el endpoint del tema y copiada, a propósito, dentro
 * de su propia prueba; con un tercer sitio la copia deja de ser una decisión y
 * pasa a ser una que se puede quedar vieja.
 */
export function destinoLocal(pedido: string): string {
  const externo = /^[/\\]{2}/.test(pedido);
  return pedido.startsWith('/') && !externo ? pedido : '/';
}
