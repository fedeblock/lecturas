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
