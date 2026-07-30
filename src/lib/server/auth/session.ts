import { createHash } from 'node:crypto';
import { eq, and, gt, lt } from 'drizzle-orm';
import { db } from '../db';
import { sesion, usuario } from '../db/schema';

const DURACION_MS = 1000 * 60 * 60 * 24 * 30; // 30 días
export const COOKIE_SESION = 'lecturas_sesion';

/**
 * Si la cookie de sesión lleva el atributo `Secure`.
 *
 * Se decide por el esquema de `ORIGIN`, no por `NODE_ENV`. La pregunta que
 * importa es «¿esta instancia se sirve por HTTPS?», y `NODE_ENV` no la
 * contesta: una instancia de producción detrás de un proxy que todavía no
 * tiene certificado —o una prueba en la LAN por `http://servidor:3000`— es
 * `production` y **no** es HTTPS.
 *
 * Con la regla vieja (`NODE_ENV === 'production'`) el login era imposible en
 * ese caso, y de la forma más confusa posible: el POST devolvía 200, la sesión
 * se creaba en la base, y el navegador descartaba la cookie en silencio por
 * venir marcada `Secure` sobre HTTP. La pantalla volvía a `/entrar` sin ningún
 * mensaje de error. Se diagnosticó mirando la cabecera `set-cookie` de una
 * respuesta real.
 *
 * `localhost` no necesita excepción: los navegadores lo tratan como contexto
 * seguro y aceptan cookies `Secure` sobre HTTP ahí.
 *
 * Sin `ORIGIN` se cae a `NODE_ENV`, que es el comportamiento de siempre para
 * el servidor de desarrollo.
 */
export function cookieSegura(): boolean {
  const origen = process.env.ORIGIN;
  if (origen) return origen.startsWith('https:');
  return process.env.NODE_ENV === 'production';
}

export type Usuario = typeof usuario.$inferSelect;

function nuevoId(): string {
  return crypto.randomUUID() + crypto.randomUUID().replaceAll('-', '');
}

// El id que viaja en la cookie nunca se guarda tal cual: si alguien lee la
// tabla `sesion` (un backup filtrado, una inyección SQL futura en otra
// consulta) no se lleva tokens de sesión utilizables directamente.
function hashId(id: string): string {
  return createHash('sha256').update(id).digest('hex');
}

export async function crearSesion(usuarioId: number) {
  const id = nuevoId();
  const expira = new Date(Date.now() + DURACION_MS);
  await db.insert(sesion).values({ id: hashId(id), usuarioId, expira });
  return { id, expira };
}

export async function validarSesion(id: string): Promise<{ usuario: Usuario } | null> {
  const filas = await db
    .select({ u: usuario, expira: sesion.expira })
    .from(sesion)
    .innerJoin(usuario, eq(usuario.id, sesion.usuarioId))
    .where(and(eq(sesion.id, hashId(id)), gt(sesion.expira, new Date()), eq(usuario.activo, true)))
    .limit(1);

  if (filas.length === 0) return null;
  return { usuario: filas[0].u };
}

export async function invalidarSesion(id: string) {
  await db.delete(sesion).where(eq(sesion.id, hashId(id)));
}

// Se llama al arrancar la aplicación. Las sesiones caducadas no rompen nada,
// pero acumularlas indefinidamente sí ensucia la tabla.
export async function purgarSesionesCaducadas() {
  await db.delete(sesion).where(lt(sesion.expira, new Date()));
}
