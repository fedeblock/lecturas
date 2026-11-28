import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '../../src/lib/server/db';
import { enlaceAcceso, localizacion, sesion, usuario } from '../../src/lib/server/db/schema';
import { crearEnlace, enlaceVigente, usarEnlace } from '../../src/lib/server/auth/enlaces';
import { hashearPassword, verificarPassword } from '../../src/lib/server/auth/password';
import { crearSesion } from '../../src/lib/server/auth/session';
import { intentosDeAcceso } from '../../src/lib/server/auth/intentos';
import { cambiarActivo, editarCuenta, restablecerPassword, ErrorAltaUsuario } from '../../src/lib/server/admin/usuarios';
import { cambiarPasswordPropia } from '../../src/lib/server/perfil';
import { limpiarTablas } from '../ayudas/db';

const VIEJA = 'clave-vieja-123';
const NUEVA = 'clave-nueva-456';
const HORA = 3_600_000;

let id: number;

async function claveActual() {
  const [u] = await db.select().from(usuario).where(eq(usuario.id, id));
  return (await verificarPassword(u.hashPassword, NUEVA)) ? NUEVA
    : (await verificarPassword(u.hashPassword, VIEJA)) ? VIEJA : 'otra';
}

describe('enlace para elegir contraseña', () => {
  beforeEach(async () => {
    await limpiarTablas();
    const [casa] = await db.insert(localizacion).values({ nombre: 'Casa' }).returning();
    const [u] = await db.insert(usuario).values({
      nombre: 'Ana', email: 'ana@ejemplo.com', hashPassword: await hashearPassword(VIEJA),
      rol: 'miembro', localizacionId: casa.id
    }).returning();
    id = u.id;
  });
  afterEach(() => vi.useRealTimers());

  it('crea un token que sirve y no se guarda en claro', async () => {
    const token = await crearEnlace(id);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(await enlaceVigente(token)).toEqual({ usuarioId: id, email: 'ana@ejemplo.com' });
    const [fila] = await db.select().from(enlaceAcceso);
    expect(fila.hashToken).not.toContain(token);
  });

  it('pasadas 48 horas ya no vale', async () => {
    const token = await crearEnlace(id);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 47 * HORA);
    expect(await enlaceVigente(token)).not.toBeNull();
    vi.setSystemTime(Date.now() + 2 * HORA);
    expect(await enlaceVigente(token)).toBeNull();
    expect(await usarEnlace(token, NUEVA)).toBe(false);
    expect(await claveActual()).toBe(VIEJA);
  });

  it('pedir otro anula el anterior', async () => {
    const primero = await crearEnlace(id);
    const segundo = await crearEnlace(id);
    expect(await enlaceVigente(primero)).toBeNull();
    expect(await enlaceVigente(segundo)).not.toBeNull();
  });

  it('solo se usa una vez', async () => {
    const token = await crearEnlace(id);
    expect(await usarEnlace(token, NUEVA)).toBe(true);
    expect(await usarEnlace(token, 'otra-mas-789')).toBe(false);
    expect(await claveActual()).toBe(NUEVA);
  });

  it('dos usos a la vez: uno gana', async () => {
    const token = await crearEnlace(id);
    const r = await Promise.all([usarEnlace(token, NUEVA), usarEnlace(token, 'otra-mas-789')]);
    expect(r.filter(Boolean)).toHaveLength(1);
  });

  it('un token inventado o deforme no vale', async () => {
    await crearEnlace(id);
    for (const t of ['x'.repeat(43), '', '../etc', 'a'.repeat(5000)]) {
      expect(await enlaceVigente(t)).toBeNull();
      expect(await usarEnlace(t, NUEVA)).toBe(false);
    }
  });

  it('una cuenta desactivada no lo puede usar', async () => {
    const token = await crearEnlace(id);
    // Sin pasar por `cambiarActivo`, que además lo borra: acá se prueba la puerta.
    await db.update(usuario).set({ activo: false }).where(eq(usuario.id, id));
    expect(await enlaceVigente(token)).toBeNull();
    expect(await usarEnlace(token, NUEVA)).toBe(false);
    expect(await claveActual()).toBe(VIEJA);
  });

  it('una contraseña corta no consume el enlace', async () => {
    const token = await crearEnlace(id);
    await expect(usarEnlace(token, 'corta')).rejects.toThrow(ErrorAltaUsuario);
    expect(await enlaceVigente(token)).not.toBeNull();
  });

  it('usarlo cambia la contraseña y cierra las sesiones', async () => {
    await crearSesion(id);
    expect(await usarEnlace(await crearEnlace(id), NUEVA)).toBe(true);
    expect(await claveActual()).toBe(NUEVA);
    expect(await db.select().from(sesion)).toHaveLength(0);
  });

  it('usarlo levanta el bloqueo de /entrar', async () => {
    while (intentosDeAcceso.intentar('ana@ejemplo.com', true));
    await usarEnlace(await crearEnlace(id), NUEVA);
    expect(intentosDeAcceso.intentar('ana@ejemplo.com', true)).toBe(true);
  });

  it.each([
    ['restablecer desde admin', () => restablecerPassword(id, NUEVA)],
    ['cambiar la propia', () => cambiarPasswordPropia(id, VIEJA, NUEVA)],
    ['cambiar el email', () => editarCuenta(id, { nombre: 'Ana', email: 'otra@ejemplo.com' })],
    ['desactivar la cuenta', () => cambiarActivo(id, false)]
  ])('%s anula el enlace enviado', async (_caso, accion) => {
    await crearEnlace(id);
    await accion();
    expect(await db.select().from(enlaceAcceso)).toHaveLength(0);
  });

  it('cambiar solo el nombre no lo anula', async () => {
    const token = await crearEnlace(id);
    await editarCuenta(id, { nombre: 'Ana María', email: ' ANA@ejemplo.com ' });
    expect(await enlaceVigente(token)).not.toBeNull();
  });
});
