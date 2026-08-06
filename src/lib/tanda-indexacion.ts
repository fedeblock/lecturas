/**
 * El tamaño de una tanda de indexación semántica.
 *
 * Vive en `$lib` y no en la ruta porque lo usan LOS DOS LADOS: la pantalla, para
 * los `min`/`max` del campo, y la acción del servidor, para acotar lo que llegue.
 * SvelteKit además no admite exportaciones sueltas en un `+page.server.ts` —solo
 * `load`, `actions` y unas pocas más— así que tampoco podría vivir allá.
 *
 * El tope no es decorativo. Cada edición son hasta cuatro llamadas de embedding
 * contra un tercero, y esto corre DENTRO de una petición HTTP: una tanda enorme
 * deja la pantalla esperando, se come el plazo de reserva de la cola y, si el
 * proxy corta antes, el trabajo hecho se pierde de vista aunque se haya
 * guardado. Doscientas rondan los cuatro minutos en el peor caso medido —una
 * tanda de 10 tardó 1,4 s con la mayoría de fragmentos sin cambios, y el peor
 * caso por edición ronda 1,1 s.
 */
export const TANDA_MINIMA = 1;
export const TANDA_MAXIMA = 200;
export const TANDA_POR_DEFECTO = 10;

/**
 * Acota lo que venga del formulario al rango, en vez de rechazarlo.
 *
 * Los `min`/`max` del campo guían a quien usa la pantalla y no protegen de nada:
 * el número es entrada del cliente. Un valor fuera de rango es alguien probando
 * con la consola, no un error que merezca una frase — pero tampoco algo que deba
 * poder pedir mil.
 */
export function tandaValida(valor: FormDataEntryValue | null): number {
  // El campo AUSENTE o vacío cae al valor por defecto, no al mínimo. Sin esta
  // línea no se distinguen: `Number(null)` y `Number('')` son 0, y
  // `Number.isInteger(0)` es true, así que un formulario sin el campo pediría
  // una sola edición por tanda. Es la misma trampa que `idPositivo` documenta
  // en las rutas de `/obra` y `/listas`.
  if (valor === null || String(valor).trim() === '') return TANDA_POR_DEFECTO;

  const n = Number(valor);
  if (!Number.isInteger(n)) return TANDA_POR_DEFECTO;
  return Math.min(TANDA_MAXIMA, Math.max(TANDA_MINIMA, n));
}
