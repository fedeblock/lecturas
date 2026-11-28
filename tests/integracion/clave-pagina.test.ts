import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../../src/lib/server/db';
import { localizacion, usuario } from '../../src/lib/server/db/schema';
import { crearEnlace, enlaceVigente } from '../../src/lib/server/auth/enlaces';
import { actions, load } from '../../src/routes/clave/[token]/+page.server';
import { limpiarTablas } from '../ayudas/db';

let token: string;

async function abrir(t: string) {
  const setHeaders = vi.fn();
  const datos = await load({ params: { token: t }, setHeaders } as unknown as Parameters<typeof load>[0]);
  return { datos, cabeceras: setHeaders.mock.calls[0]?.[0] };
}

/** El envío del formulario, como lo vería el navegador. */
async function enviar(t: string, nueva: string, repetida = nueva) {
  try {
    const r = await actions.default({
      params: { token: t },
      request: new Request('http://localhost/clave/x', { method: 'POST', body: new URLSearchParams({ nueva, repetida }) })
    } as unknown as Parameters<typeof actions.default>[0]);
    return { status: (r as { status: number }).status, a: null };
  } catch (e) {
    const r = e as { status: number; location: string };
    return { status: r.status, a: r.location };
  }
}

describe('la página del enlace', () => {
  beforeEach(async () => {
    await limpiarTablas();
    const [casa] = await db.insert(localizacion).values({ nombre: 'Casa' }).returning();
    const [u] = await db.insert(usuario).values({
      nombre: 'Ana', email: 'ana@ejemplo.com', hashPassword: 'x', rol: 'miembro', localizacionId: casa.id
    }).returning();
    token = await crearEnlace(u.id);
  });

  it('abrirla no consume el enlace', async () => {
    expect((await abrir(token)).datos).toMatchObject({ valido: true, email: 'ana@ejemplo.com' });
    expect((await abrir(token)).datos).toMatchObject({ valido: true, email: 'ana@ejemplo.com' });
  });

  // El token va en la URL: ni se guarda en caché ni viaja en el Referer.
  it('manda no-store y no-referrer', async () => {
    expect((await abrir(token)).cabeceras)
      .toEqual({ 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' });
  });

  it('un token inventado no revela nada', async () => {
    expect((await abrir('x'.repeat(43))).datos).toMatchObject({ valido: false, email: null });
    expect((await enviar('x'.repeat(43), 'clave-nueva-456')).status).toBe(400);
  });

  it('si no coinciden o es corta, 400 y el enlace sigue vivo', async () => {
    expect((await enviar(token, 'clave-nueva-456', 'otra-cosa-789')).status).toBe(400);
    expect((await enviar(token, 'corta')).status).toBe(400);
    expect(await enlaceVigente(token)).not.toBeNull();
  });

  it('al guardar manda a entrar, sin iniciar sesión sola', async () => {
    expect(await enviar(token, 'clave-nueva-456')).toEqual({ status: 303, a: '/entrar?clave=guardada' });
    expect(await enlaceVigente(token)).toBeNull();
  });
});
