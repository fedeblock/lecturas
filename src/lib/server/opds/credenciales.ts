import { createHash, randomBytes } from 'node:crypto';
import { and, count, eq, isNull } from 'drizzle-orm';
import { db } from '../db';
import { opdsCredencial, usuario } from '../db/schema';
import type { Usuario } from '../auth/session';

type CodigoCredencialOpds = 'nombre' | 'limite' | 'cuenta' | 'no_encontrada';
export class ErrorCredencialOpds extends Error {
  codigo: CodigoCredencialOpds;
  constructor(codigo: CodigoCredencialOpds) { super(codigo); this.codigo = codigo; }
}
const hash = (clave: string) => createHash('sha256').update(clave).digest('hex');

export async function crearCredencial(usuarioId: number, nombre: string) {
  nombre = nombre.trim();
  if (!nombre || nombre.length > 80) throw new ErrorCredencialOpds('nombre');
  return db.transaction(async tx => {
    // El bloqueo por cuenta evita superar el límite con dos altas concurrentes.
    const [u] = await tx.select({ id: usuario.id }).from(usuario)
      .where(and(eq(usuario.id, usuarioId), eq(usuario.activo, true))).for('update');
    if (!u) throw new ErrorCredencialOpds('cuenta');
    const [{ cantidad }] = await tx.select({ cantidad: count() }).from(opdsCredencial)
      .where(and(eq(opdsCredencial.usuarioId, usuarioId), isNull(opdsCredencial.revocadoEn)));
    if (cantidad >= 10) throw new ErrorCredencialOpds('limite');
    const clave = 'opds_' + randomBytes(32).toString('base64url');
    const [c] = await tx.insert(opdsCredencial).values({ usuarioId, nombre, hashClave: hash(clave) }).returning({ id: opdsCredencial.id });
    return { id: c.id, clave };
  });
}
export async function listarCredenciales(usuarioId: number) {
  return db.select({ id: opdsCredencial.id, nombre: opdsCredencial.nombre, creado: opdsCredencial.creado })
    .from(opdsCredencial).where(and(eq(opdsCredencial.usuarioId, usuarioId), isNull(opdsCredencial.revocadoEn)))
    .orderBy(opdsCredencial.id);
}
export async function revocarCredencial(usuarioId: number, id: number) {
  const filas = await db.update(opdsCredencial).set({ revocadoEn: new Date() })
    .where(and(eq(opdsCredencial.id, id), eq(opdsCredencial.usuarioId, usuarioId), isNull(opdsCredencial.revocadoEn)))
    .returning({ id: opdsCredencial.id });
  if (!filas.length) throw new ErrorCredencialOpds('no_encontrada');
}
export async function validarCredencial(email: string, clave: string): Promise<Usuario | null> {
  if (!/^opds_[A-Za-z0-9_-]{43}$/.test(clave)) return null;
  const [fila] = await db.select({ u: usuario }).from(opdsCredencial)
    .innerJoin(usuario, eq(usuario.id, opdsCredencial.usuarioId))
    .where(and(eq(opdsCredencial.hashClave, hash(clave)), isNull(opdsCredencial.revocadoEn),
      eq(usuario.email, email.trim().toLowerCase()), eq(usuario.activo, true))).limit(1);
  return fila?.u ?? null;
}
