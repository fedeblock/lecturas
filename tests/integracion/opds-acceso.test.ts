import { beforeEach, describe, expect, it, vi } from 'vitest';
import { handle } from '../../src/hooks.server';
import { db } from '../../src/lib/server/db';
import { localizacion, usuario } from '../../src/lib/server/db/schema';
import { crearCredencial } from '../../src/lib/server/opds/credenciales';
import { crearSesion } from '../../src/lib/server/auth/session';
import { limpiarTablas } from '../ayudas/db';

beforeEach(limpiarTablas);
async function contexto() {
  const [casa] = await db.insert(localizacion).values({ nombre: 'Casa' }).returning();
  const [u] = await db.insert(usuario).values({ nombre: 'Ana', email: 'ana@e.com', hashPassword: 'x', localizacionId: casa.id }).returning();
  const c = await crearCredencial(u.id, 'Kobo');
  return { u, cabecera: 'Basic ' + Buffer.from(`${u.email}:${c.clave}`).toString('base64') };
}
async function consultar(path: string, authorization?: string, method = 'GET', cookie?: string) {
  const request = new Request(`https://libros.test${path}`, { method, headers: authorization ? { authorization } : {} });
  const resolve = vi.fn(async (event: any) => new Response(String(event.locals.usuario?.id ?? 'sin sesión')));
  const event = { request, url: new URL(request.url), cookies: { get: () => cookie }, locals: {} };
  const response = await Promise.resolve(handle({ event, resolve } as any)).catch((e: any) => {
    if (e.status === 303) return new Response(null, { status: e.status, headers: { location: e.location } });
    throw e;
  });
  return { response, resolve };
}
describe('frontera HTTP OPDS', () => {
  it('responde 401 con challenge sin redirigir feeds ni recursos', async () => {
    for (const path of ['/opds', '/opds/libros', '/opds/portada/1/96', '/opds/ebook/1/EPUB']) {
      const { response, resolve } = await consultar(path);
      expect(response.status).toBe(401); expect(response.headers.get('www-authenticate')).toContain('Basic');
      expect(response.headers.has('location')).toBe(false); expect(resolve).not.toHaveBeenCalled();
    }
  });
  it('acepta Basic solo dentro del ámbito y GET/HEAD', async () => {
    const { u, cabecera } = await contexto();
    for (const method of ['GET', 'HEAD']) {
      const { response } = await consultar('/opds/libros', cabecera, method);
      expect(response.status).toBe(200); expect(await response.text()).toBe(String(u.id));
    }
    for (const path of ['/perfil?/datos', '/obra/1?/enviarEmail', '/opds-otro']) {
      expect((await consultar(path, cabecera, 'POST')).response.status).toBe(303);
    }
    expect((await consultar('/opds/libros', cabecera, 'POST')).response.status).toBe(405);
  });
  it('permite sesión web pero no oculta Authorization inválido con esa cookie', async () => {
    const { u } = await contexto(); const s = await crearSesion(u.id);
    expect((await consultar('/opds', undefined, 'GET', s.id)).response.status).toBe(200);
    expect((await consultar('/opds', 'Basic !!!', 'GET', s.id)).response.status).toBe(401);
    expect((await consultar('/entrar')).response.status).toBe(200);
  });
});
