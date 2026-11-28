/**
 * Cuántas veces se puede probar una contraseña antes de tener que esperar.
 *
 * Se cuenta por EMAIL y no por dirección IP: detrás de un proxy todas las
 * peticiones llegan con la IP del proxy, así que un solo atacante dejaría fuera
 * a toda la casa. El precio es que alguien puede bloquear una cuenta ajena a
 * fuerza de fallar; la espera es corta y la aplicación no está en internet.
 *
 * El intento se anota ANTES de verificar y no después de fallar: contando los
 * fallos, treinta peticiones lanzadas a la vez pasan todas el control antes de
 * que haya fallado ninguna. Quien entra bien borra su cuenta.
 *
 * Vive en memoria: hay un solo proceso, y reiniciarlo perdona.
 */
export function crearLimitador({ maximo, ventanaMs, claves }: {
  maximo: number;
  ventanaMs: number;
  /** Tope de claves recordadas. Acotar el LARGO de cada una es de quien llama. */
  claves: number;
}) {
  const cuentas = new Map<string, { n: number; hasta: number }>();

  /**
   * Libera un hueco sin perdonar a nadie bloqueado: si bastara con llenar el
   * contador para borrarlo, el límite no limitaría nada. Salen las vencidas y,
   * si no hay, la que menos intentos lleva. Con todas bloqueadas no hay hueco.
   */
  function hacerSitio(ahora: number): boolean {
    for (const [k, c] of cuentas) if (c.hasta <= ahora) cuentas.delete(k);
    if (cuentas.size < claves) return true;
    let sobra: string | undefined;
    let menos = maximo;
    for (const [k, c] of cuentas) {
      if (c.n < menos) [sobra, menos] = [k, c.n];
    }
    return sobra !== undefined && cuentas.delete(sobra);
  }

  return {
    /** Anota un intento y dice si se puede seguir adelante con él. */
    intentar(clave: string): boolean {
      const ahora = Date.now();
      const c = cuentas.get(clave);
      if (c && c.hasta > ahora) {
        // Insistir bloqueado no alarga la espera.
        if (c.n >= maximo) return false;
        c.n++;
        return true;
      }
      cuentas.delete(clave);
      if (cuentas.size >= claves && !hacerSitio(ahora)) return false;
      cuentas.set(clave, { n: 1, hasta: ahora + ventanaMs });
      return true;
    },
    olvidar(clave: string): void {
      cuentas.delete(clave);
    }
  };
}

export const intentosDeAcceso = crearLimitador({
  maximo: 10, ventanaMs: 15 * 60_000, claves: 10_000
});
