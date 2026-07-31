import { hash, verify } from '@node-rs/argon2';

// Parámetros recomendados por OWASP para argon2id: 19 MiB, 2 iteraciones,
// paralelismo 1. Suficiente para un servidor doméstico con pocos usuarios.
const OPCIONES = { memoryCost: 19456, timeCost: 2, parallelism: 1 };

export function hashearPassword(plano: string): Promise<string> {
  return hash(plano, OPCIONES);
}

export async function verificarPassword(hashGuardado: string, plano: string): Promise<boolean> {
  try {
    return await verify(hashGuardado, plano, OPCIONES);
  } catch (error) {
    // `false` y no propagar: un hash con otro formato —de otra versión de los
    // parámetros, o una fila tocada a mano— tiene que dar «no coincide», no un 500.
    //
    // Pero DEJA RASTRO, que antes no dejaba. argon2 también puede fallar por algo
    // que no es el hash: memoria, el módulo nativo, el pool de hilos. Ese caso
    // llegaba a la pantalla como «Email o contraseña incorrectos», o sea que la
    // aplicación le mentía a quien tenía la contraseña bien, y no quedaba nada en
    // ningún log para descubrirlo. Se detectó persiguiendo un fallo intermitente de
    // la suite E2E donde un login correcto no abría sesión.
    console.error('[auth] argon2 no pudo verificar la contraseña:', error);
    return false;
  }
}

// Hash contra el que se verifica cuando no hay usuario (o no puede iniciar
// sesión) para que el intento pague el mismo costo de argon2 que un login
// real y no delate por temporización qué emails existen. Se calcula una
// sola vez con hashearPassword — nunca un literal fijo — para no
// desincronizarse si OPCIONES cambia.
//
// Si el primer cálculo falla, la promesa cacheada queda rechazada para
// siempre: sin el `catch` de abajo, un único fallo transitorio de argon2
// convertiría cada login con un email inexistente en un 500 hasta reiniciar
// el proceso. Al limpiar la caché en el fallo, el siguiente intento vuelve a
// calcularlo.
let hashSenueloPromise: Promise<string> | null = null;

export function hashSenuelo(): Promise<string> {
  if (!hashSenueloPromise) {
    hashSenueloPromise = hashearPassword('contraseña-señuelo-sin-uso-real');
    hashSenueloPromise.catch(() => {
      hashSenueloPromise = null;
    });
  }
  return hashSenueloPromise;
}
