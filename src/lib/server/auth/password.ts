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
  } catch {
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
