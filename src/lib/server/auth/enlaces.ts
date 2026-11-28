/**
 * Los enlaces de un solo uso para elegir contraseña.
 *
 * Quien tiene el enlace puede quedarse con la cuenta, así que: es al azar y de
 * 256 bits, caduca, sirve una vez, y deja de valer en cuanto la contraseña o el
 * email cambian por otro lado o la cuenta se desactiva.
 */
import { createHash, randomBytes } from 'node:crypto';
import { and, eq, gt } from 'drizzle-orm';
import { m } from '$lib/paraglide/messages.js';
import { db } from '../db';
import { enlaceAcceso, sesion, usuario } from '../db/schema';
import { ErrorAltaUsuario, MINIMO_PASSWORD } from '../admin/usuarios';
import { hashearPassword } from './password';
import { intentosDeAcceso } from './intentos';

export const VIGENCIA_ENLACE_MS = 48 * 3_600_000;

const huella = (token: string) => createHash('sha256').update(token).digest('hex');
/** 32 bytes en base64url. Lo que no tenga esta forma ni se busca. */
const bienFormado = (token: string) => /^[A-Za-z0-9_-]{43}$/.test(token);

export async function crearEnlace(usuarioId: number): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  const fila = {
    hashToken: huella(token),
    expira: new Date(Date.now() + VIGENCIA_ENLACE_MS),
    creado: new Date()
  };
  await db.insert(enlaceAcceso).values({ usuarioId, ...fila })
    .onConflictDoUpdate({ target: enlaceAcceso.usuarioId, set: fila });
  return token;
}

/** De quién es el enlace, o null si ya no vale. Mirarlo no lo consume. */
export async function enlaceVigente(token: string) {
  if (!bienFormado(token)) return null;
  const [fila] = await db.select({ usuarioId: usuario.id, email: usuario.email })
    .from(enlaceAcceso)
    .innerJoin(usuario, eq(usuario.id, enlaceAcceso.usuarioId))
    .where(and(
      eq(enlaceAcceso.hashToken, huella(token)),
      gt(enlaceAcceso.expira, new Date()),
      eq(usuario.activo, true)
    ))
    .limit(1);
  return fila ?? null;
}

/** Cambia la contraseña con el enlace. `false` si el enlace no vale. */
export async function usarEnlace(token: string, nueva: string): Promise<boolean> {
  if (nueva.length < MINIMO_PASSWORD) {
    throw new ErrorAltaUsuario(m.dom_password_minimo({ minimo: MINIMO_PASSWORD }));
  }
  // Antes de gastar un argon2: la ruta es pública.
  const de = await enlaceVigente(token);
  if (!de) return false;
  const hashPassword = await hashearPassword(nueva);

  const hecho = await db.transaction(async (tx) => {
    // El borrado ES el permiso: de dos envíos a la vez, solo uno se lleva la fila.
    const [gastado] = await tx.delete(enlaceAcceso)
      .where(and(eq(enlaceAcceso.hashToken, huella(token)), gt(enlaceAcceso.expira, new Date())))
      .returning({ usuarioId: enlaceAcceso.usuarioId });
    if (!gastado) return false;
    const [u] = await tx.update(usuario).set({ hashPassword })
      .where(and(eq(usuario.id, gastado.usuarioId), eq(usuario.activo, true)))
      .returning({ id: usuario.id });
    if (!u) return false;
    // Es también la salida de una cuenta que otro está usando.
    await tx.delete(sesion).where(eq(sesion.usuarioId, u.id));
    return true;
  });

  // Quien venía de fallar diez veces tiene que poder entrar con la nueva.
  if (hecho) intentosDeAcceso.olvidar(de.email);
  return hecho;
}

export async function anularEnlace(usuarioId: number): Promise<void> {
  await db.delete(enlaceAcceso).where(eq(enlaceAcceso.usuarioId, usuarioId));
}
