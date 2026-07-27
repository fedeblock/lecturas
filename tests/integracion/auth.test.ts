import { eq } from 'drizzle-orm';
import { describe, it, expect, beforeEach } from 'vitest';
import { db } from '../../src/lib/server/db';
import { hogar, usuario } from '../../src/lib/server/db/schema';
import { hashearPassword, verificarPassword } from '../../src/lib/server/auth/password';
import { crearSesion, validarSesion, invalidarSesion } from '../../src/lib/server/auth/session';
import { limpiarTablas } from '../ayudas/db';

async function usuarioDePrueba() {
  const [casa] = await db.insert(hogar).values({ nombre: 'Casa' }).returning();
  const [u] = await db.insert(usuario).values({
    nombre: 'Fede', email: 'fede@ejemplo.com',
    hashPassword: await hashearPassword('secreto123'), rol: 'admin', hogarId: casa.id
  }).returning();
  return u;
}

describe('contraseñas', () => {
  it('verifica la contraseña correcta y rechaza la incorrecta', async () => {
    const hash = await hashearPassword('secreto123');
    expect(hash).not.toBe('secreto123');
    expect(await verificarPassword(hash, 'secreto123')).toBe(true);
    expect(await verificarPassword(hash, 'otra')).toBe(false);
  });
});

describe('sesiones', () => {
  beforeEach(limpiarTablas);

  it('crea una sesión que valida y devuelve el usuario', async () => {
    const u = await usuarioDePrueba();
    const s = await crearSesion(u.id);
    const resultado = await validarSesion(s.id);
    expect(resultado?.usuario.email).toBe('fede@ejemplo.com');
  });

  it('devuelve null para una sesión inexistente', async () => {
    expect(await validarSesion('no-existe')).toBeNull();
  });

  it('deja de validar tras invalidar la sesión', async () => {
    const u = await usuarioDePrueba();
    const s = await crearSesion(u.id);
    await invalidarSesion(s.id);
    expect(await validarSesion(s.id)).toBeNull();
  });

  it('no valida un usuario desactivado', async () => {
    const u = await usuarioDePrueba();
    const s = await crearSesion(u.id);
    await db.update(usuario).set({ activo: false }).where(eq(usuario.id, u.id));
    expect(await validarSesion(s.id)).toBeNull();
  });
});
