import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { db } from '../../src/lib/server/db';
import { localizacion, usuario } from '../../src/lib/server/db/schema';
import { hashearPassword } from '../../src/lib/server/auth/password';
import { actions } from '../../src/routes/entrar/+page.server';
import { limpiarTablas } from '../ayudas/db';

const CLAVE = 'clave-correcta-123';

/** El resultado de un envío del formulario, como lo vería el navegador. */
async function entrar(email: string, password: string) {
  const cookies = { set: vi.fn() };
  try {
    const r = await actions.default({
      request: new Request('http://localhost/entrar', {
        method: 'POST', body: new URLSearchParams({ email, password })
      }),
      cookies
    } as unknown as Parameters<typeof actions.default>[0]);
    return { status: (r as { status: number }).status, sesion: cookies.set.mock.calls.length > 0 };
  } catch (e) {
    return { status: (e as { status: number }).status, sesion: cookies.set.mock.calls.length > 0 };
  }
}

const fallar = async (email: string, veces: number) => {
  for (let i = 0; i < veces; i++) expect((await entrar(email, `mala-${i}`)).status).toBe(400);
};

describe('límite de intentos al entrar', () => {
  // Cada prueba usa su propia cuenta: lo contado vive en memoria y sobrevive de
  // una prueba a la siguiente.
  beforeAll(async () => {
    await limpiarTablas();
    const [casa] = await db.insert(localizacion).values({ nombre: 'Casa' }).returning();
    const hashPassword = await hashearPassword(CLAVE);
    await db.insert(usuario).values(
      ['bloqueo', 'reinicio', 'espera', 'paralelo', 'mayusculas'].map((n) => ({
        nombre: n, email: `${n}@ejemplo.com`, hashPassword,
        rol: 'miembro' as const, localizacionId: casa.id
      }))
    );
  });

  afterEach(() => vi.useRealTimers());

  it('tras diez fallos no entra ni con la contraseña correcta', async () => {
    await fallar('bloqueo@ejemplo.com', 10);
    expect(await entrar('bloqueo@ejemplo.com', CLAVE)).toEqual({ status: 429, sesion: false });
  });

  it('responde igual a un email que no tiene cuenta', async () => {
    await fallar('nadie@ejemplo.com', 10);
    expect((await entrar('nadie@ejemplo.com', 'otra')).status).toBe(429);
  });

  it('entrar bien borra los fallos anteriores', async () => {
    await fallar('reinicio@ejemplo.com', 9);
    expect((await entrar('reinicio@ejemplo.com', CLAVE)).status).toBe(303);
    await fallar('reinicio@ejemplo.com', 9);
    expect((await entrar('reinicio@ejemplo.com', CLAVE)).status).toBe(303);
  });

  it('pasado un cuarto de hora deja volver a probar', async () => {
    await fallar('espera@ejemplo.com', 10);
    expect((await entrar('espera@ejemplo.com', CLAVE)).status).toBe(429);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 15 * 60_000 + 1000);
    expect((await entrar('espera@ejemplo.com', CLAVE)).status).toBe(303);
  });

  it('lanzados a la vez tampoco pasan de diez', async () => {
    const r = await Promise.all(
      Array.from({ length: 30 }, (_, i) => entrar('paralelo@ejemplo.com', `mala-${i}`))
    );
    expect(r.filter((x) => x.status === 400)).toHaveLength(10);
    expect(r.filter((x) => x.status === 429)).toHaveLength(20);
  });

  // Un email de megas guardado como clave llenaría la memoria. No se cuenta:
  // se rechaza antes.
  it('un email imposiblemente largo se rechaza sin llegar a contarse', async () => {
    await fallar(`${'x'.repeat(300)}@ejemplo.com`, 12);
  });

  it('cambiar mayúsculas o espacios no da intentos nuevos', async () => {
    await fallar('mayusculas@ejemplo.com', 10);
    expect((await entrar('  MAYUSCULAS@Ejemplo.com ', CLAVE)).status).toBe(429);
  });
});
