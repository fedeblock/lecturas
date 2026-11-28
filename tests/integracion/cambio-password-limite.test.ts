import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '../../src/lib/server/db';
import { localizacion, usuario } from '../../src/lib/server/db/schema';
import { hashearPassword, verificarPassword } from '../../src/lib/server/auth/password';
import { cambiarPasswordPropia } from '../../src/lib/server/perfil';
import { limpiarTablas } from '../ayudas/db';

const ACTUAL = 'clave-actual-123';
const NUEVA = 'clave-nueva-456';

/*
  Pedir la contraseña actual frena a quien encuentra una sesión abierta solo si
  no puede probarlas todas.
*/
describe('límite al cambiar la contraseña propia', () => {
  const ids: Record<string, number> = {};

  // Una cuenta por prueba: lo contado vive en memoria entre una y otra.
  beforeAll(async () => {
    await limpiarTablas();
    const [casa] = await db.insert(localizacion).values({ nombre: 'Casa' }).returning();
    const hashPassword = await hashearPassword(ACTUAL);
    for (const nombre of ['bloqueo', 'reinicio', 'espera']) {
      const [u] = await db.insert(usuario).values({
        nombre, email: `${nombre}@ejemplo.com`, hashPassword, rol: 'miembro', localizacionId: casa.id
      }).returning();
      ids[nombre] = u.id;
    }
  });

  afterEach(() => vi.useRealTimers());

  const fallar = async (id: number, veces: number) => {
    for (let i = 0; i < veces; i++) {
      await expect(cambiarPasswordPropia(id, `mala-clave-${i}`, NUEVA)).rejects.toThrow(/no es|no coincide|incorrecta/i);
    }
  };

  it('tras diez fallos no la cambia ni con la actual correcta', async () => {
    await fallar(ids.bloqueo, 10);
    await expect(cambiarPasswordPropia(ids.bloqueo, ACTUAL, NUEVA)).rejects.toThrow(/Demasiados intentos/);
    const [u] = await db.select().from(usuario).where(eq(usuario.id, ids.bloqueo));
    expect(await verificarPassword(u.hashPassword, ACTUAL)).toBe(true);
  });

  it('acertar borra los fallos anteriores', async () => {
    await fallar(ids.reinicio, 9);
    await cambiarPasswordPropia(ids.reinicio, ACTUAL, NUEVA);
    await fallar(ids.reinicio, 9);
    await cambiarPasswordPropia(ids.reinicio, NUEVA, ACTUAL);
  });

  it('pasado un cuarto de hora deja volver a probar', async () => {
    await fallar(ids.espera, 10);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 15 * 60_000 + 1000);
    await cambiarPasswordPropia(ids.espera, ACTUAL, NUEVA);
  });
});
