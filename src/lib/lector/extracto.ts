/**
 * Cómo se guarda y se muestra un trozo de libro.
 *
 * Vive fuera del componente por lo mismo que el índice: es lógica pura, y es de
 * la que se rompe en silencio. En las capturas de la revisión se veían cortes a
 * mitad de palabra —«…La hija de éste lo r», «to me—I can think of hu»— porque
 * se cortaba por número de letras y nada más.
 */

/**
 * Corta en el espacio ANTERIOR al límite y cierra con «…».
 *
 * Si el espacio queda demasiado atrás —una palabra larguísima, una URL— se
 * corta seco en el límite: vale más un corte feo que devolver tres palabras
 * cuando se pidieron noventa letras.
 */
export function cortar(texto: string, n: number): string {
  const limpio = texto.replace(/\s+/g, ' ').trim();
  if (limpio.length <= n) return limpio;
  const corte = limpio.lastIndexOf(' ', n);
  return limpio.slice(0, corte > n * 0.6 ? corte : n).trim() + '…';
}

/**
 * Un subrayado largo se cita por su PRINCIPIO y su FINAL, con «…» en medio.
 *
 * Es como se cita de verdad: quedarse sólo con el arranque tira justamente el
 * remate, que suele ser por lo que se subrayó la frase.
 */
export function citar(texto: string, n: number): string {
  const limpio = texto.replace(/\s+/g, ' ').trim();
  if (limpio.length <= n) return limpio;

  const mitad = Math.floor(n / 2);

  const finPrincipio = limpio.lastIndexOf(' ', mitad);
  const a = limpio.slice(0, finPrincipio > mitad * 0.5 ? finPrincipio : mitad).trim();

  const cola = limpio.slice(limpio.length - mitad);
  const inicioFinal = cola.indexOf(' ');
  const b = (inicioFinal >= 0 && inicioFinal < mitad * 0.5 ? cola.slice(inicioFinal + 1) : cola).trim();

  return `${a}… ${b}`;
}

/**
 * Cuánto se guarda de una cita.
 *
 * 160 y no 90: en el riel `-webkit-line-clamp: 3` ya recorta lo que se ve, así
 * que lo guardado no manda en el alto de la lista — y el extracto generoso es
 * el que sirve para copiar la cita, que es media razón de subrayar en digital.
 */
export const LARGO_CITA = 160;

/** Lo que se guarda de un marcapáginas: el arranque de la página visible. */
export const LARGO_PAGINA = 92;

/**
 * Una cita copiada, con su procedencia.
 *
 * Copiar es media razón de subrayar en digital, y una cita sin de dónde salió
 * no sirve para nada: lo que se pega en otro sitio tiene que poder devolverte al
 * libro. La forma es la de una cita corriente —«texto» — Título, Autor ·
 * Capítulo— y la nota propia va debajo, separada, porque no es del libro.
 *
 * Cada pieza puede faltar y ninguna deja rastro cuando falta: media biblioteca
 * son EPUB sin autor declarado o sin índice, y `— Odisea, · ` sería peor que no
 * decir nada.
 */
export function citaConProcedencia(cita: {
  extracto: string;
  titulo: string;
  autores?: string | null;
  capitulo?: string | null;
  nota?: string | null;
}): string {
  const obra = [cita.titulo.trim(), cita.autores?.trim()].filter(Boolean).join(', ');
  const procedencia = [obra, cita.capitulo?.trim()].filter(Boolean).join(' · ');

  const texto = cita.extracto.trim();
  const primera = texto ? `«${texto}»${procedencia ? ` — ${procedencia}` : ''}` : procedencia;

  const nota = cita.nota?.trim();
  return nota ? `${primera}\n\n${nota}` : primera;
}
