const DIA = 24 * 60 * 60 * 1000;

/**
 * Cuántos días enteros pasaron entre dos momentos.
 *
 * Existe porque el mismo préstamo se contaba en dos lugares con dos redondeos: la
 * tabla de «Ya volvieron» hacía `Math.max(1, Math.round(...))` y el componente
 * `Antiguedad` `Math.floor(...)`, así que un libro prestado y devuelto el mismo día
 * decía «1 d» en Préstamos y «0 días» en la ficha. Un solo hecho, dos números, en
 * dos pantallas del mismo producto.
 *
 * `Math.floor` y no `Math.round`: «lleva 3 días» significa que ya pasaron tres, no
 * que se está más cerca de tres que de dos. Y con eso un préstamo del mismo día da
 * 0, que es la verdad — el piso de 1 que tenía la tabla convertía «lo devolvió a la
 * tarde» en un día entero.
 *
 * `Math.max(0, …)` sí se conserva: una fecha de devolución anterior a la de
 * préstamo es un dato mal cargado, y un número negativo de días no ayuda a nadie a
 * darse cuenta.
 */
export function diasEntre(desde: Date | string, hasta: Date | string | null = null): number {
  const inicio = new Date(desde).getTime();
  const fin = hasta === null ? Date.now() : new Date(hasta).getTime();
  return Math.max(0, Math.floor((fin - inicio) / DIA));
}

/**
 * «hoy», «hace 3 días», «hace 4 meses», «hace más de 1 año».
 *
 * Vive acá y no dentro de `Antiguedad` para poder probarla: el defecto que tenía
 * —«hace más de 0 años»— es una frontera aritmética, y las fronteras se prueban con
 * una tabla de números, no abriendo un navegador.
 *
 * Español a mano, con singular y plural escritos: nunca «1 días».
 */
export function haceCuanto(dias: number): string {
  if (dias <= 0) return 'hoy';
  if (dias === 1) return 'hace 1 día';
  if (dias < 31) return `hace ${dias} días`;

  // El corte entre meses y años se decide con DÍAS.
  //
  // Antes era `if (meses < 12)` sobre `Math.round(dias / 30)`, y entre 345 y 364 días
  // eso da 12 mientras `Math.floor(dias / 365)` todavía da 0: la frase salía «hace
  // más de 0 años». Se leía en la lista de préstamos abiertos, ordenada del más viejo
  // primero, así que el afectado quedaba arriba de todo.
  if (dias < 365) {
    const meses = Math.round(dias / 30);
    return meses === 1 ? 'hace 1 mes' : `hace ${meses} meses`;
  }

  const anios = Math.floor(dias / 365);
  return anios === 1 ? 'hace más de 1 año' : `hace más de ${anios} años`;
}
