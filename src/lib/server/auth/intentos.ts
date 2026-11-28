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
function crearContador(maximo: number, ventanaMs: number, tope: number) {
  const cuentas = new Map<string, { n: number; hasta: number }>();

  return {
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
      // Un `Map` recorre en orden de alta: la primera es la más antigua.
      if (cuentas.size >= tope) cuentas.delete(cuentas.keys().next().value!);
      cuentas.set(clave, { n: 1, hasta: ahora + ventanaMs });
      return true;
    },
    olvidar(clave: string): void {
      cuentas.delete(clave);
    }
  };
}

/**
 * Los emails con cuenta y sin ella se cuentan APARTE, porque un solo contador
 * con tope no tiene salida buena cuando alguien lo llena de emails inventados:
 * si hace sitio, perdona a la cuenta atacada; si no lo hace, no entra nadie.
 *
 * Los de cuentas son tantos como cuentas, así que no necesitan tope y nada los
 * expulsa. Los inventados sí, y olvidarlos no da acceso a nada. Lo que queda: a
 * fuerza de diez mil peticiones se puede averiguar si UN email tiene cuenta,
 * mirando si sigue bloqueado después. Se acepta; las otras dos salidas eran
 * peores.
 */
export function crearControlDeAcceso({ maximo, ventanaMs, sinCuenta }: {
  maximo: number;
  ventanaMs: number;
  /** Tope de emails sin cuenta recordados. Acotar su LARGO es de quien llama. */
  sinCuenta: number;
}) {
  const conCuenta = crearContador(maximo, ventanaMs, Infinity);
  const ajenos = crearContador(maximo, ventanaMs, sinCuenta);

  return {
    /** Anota un intento y dice si se puede seguir adelante con él. */
    intentar(email: string, tieneCuenta: boolean): boolean {
      return (tieneCuenta ? conCuenta : ajenos).intentar(email);
    },
    olvidar(email: string): void {
      conCuenta.olvidar(email);
    }
  };
}

export const intentosDeAcceso = crearControlDeAcceso({
  maximo: 10, ventanaMs: 15 * 60_000, sinCuenta: 10_000
});

/**
 * Los intentos de adivinar la contraseña ACTUAL al cambiarla, para quien
 * encuentra una sesión abierta. Se cuenta por cuenta, así que no necesita tope,
 * y aparte de `/entrar`: fallar acá no deja a nadie sin poder entrar.
 */
export const intentosDeCambio = crearContador(10, 15 * 60_000, Infinity);
