import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';

// Ninguna prueba envía correo: el `.env` de quien desarrolla puede tener SMTP real.
const correo = vi.hoisted(() => ({ configurado: true, enviar: vi.fn() }));
vi.mock('$lib/server/correo', () => ({
  correoConfigurado: () => correo.configurado,
  enviarCorreo: correo.enviar
}));

import { db } from '../../src/lib/server/db';
import { enlaceAcceso, localizacion, usuario } from '../../src/lib/server/db/schema';
import { enlaceVigente } from '../../src/lib/server/auth/enlaces';
import { actions, load } from '../../src/routes/admin/usuarios/+page.server';
import { limpiarTablas } from '../ayudas/db';

let casa: number;
let ana: number;

type Cuenta = { rol: 'admin' | 'miembro' };
const admin: Cuenta = { rol: 'admin' };

async function accion(nombre: 'crear' | 'enviarEnlace', campos: Record<string, string>, quien: Cuenta = admin) {
  const r = await actions[nombre]({
    locals: { usuario: { id: 999, ...quien } },
    request: new Request('http://host-falso.invalid/admin/usuarios', { method: 'POST', body: new URLSearchParams(campos) })
  } as unknown as Parameters<typeof actions.crear>[0]);
  return r as Record<string, any>;
}

const alta = (extra: Record<string, string> = {}) =>
  accion('crear', { nombre: 'Beto', email: 'beto@ejemplo.com', localizacionId: String(casa), rol: 'miembro', ...extra });

const enviado = () => correo.enviar.mock.calls[0][0] as { a: string; asunto: string; texto: string };
const tokenDe = (texto: string) => /\/clave\/([A-Za-z0-9_-]+)/.exec(texto)![1];

describe('enviar el enlace de acceso', () => {
  beforeEach(async () => {
    await limpiarTablas();
    correo.configurado = true;
    correo.enviar.mockReset().mockResolvedValue(undefined);
    vi.stubEnv('ORIGIN', 'https://biblioteca.ejemplo.com');
    const [c] = await db.insert(localizacion).values({ nombre: 'Casa' }).returning();
    casa = c.id;
    const [u] = await db.insert(usuario).values({
      nombre: 'Ana', email: 'ana@ejemplo.com', emailEbooks: 'kindle@ejemplo.com',
      hashPassword: 'x', rol: 'miembro', localizacionId: casa
    }).returning();
    ana = u.id;
  });
  afterEach(() => vi.unstubAllEnvs());

  it('envía al email de acceso un enlace que sirve, armado con ORIGIN', async () => {
    expect(await accion('enviarEnlace', { id: String(ana) })).toEqual({ enlaceEnviado: ana });
    expect(enviado().a).toBe('ana@ejemplo.com');
    expect(enviado().texto).toContain('https://biblioteca.ejemplo.com/clave/');
    expect(enviado().texto).toContain('ana@ejemplo.com');
    expect(enviado().texto).toContain('48');
    expect(await enlaceVigente(tokenDe(enviado().texto))).toMatchObject({ usuarioId: ana });
  });

  it.each([[null, 'Tu cuenta en Lecturas'], ['en' as const, 'Your Lecturas account']])(
    'en el idioma de la cuenta (%s)', async (idioma, asunto) => {
      await db.update(usuario).set({ idioma }).where(eq(usuario.id, ana));
      await accion('enviarEnlace', { id: String(ana) });
      expect(enviado().asunto).toBe(asunto);
    });

  it('el correo usa el nombre de la instalación', async () => {
    vi.stubEnv('NOMBRE_APP', 'CasaLibros');
    await db.update(usuario).set({ idioma: null }).where(eq(usuario.id, ana));
    await accion('enviarEnlace', { id: String(ana) });
    expect(enviado().asunto).toBe('Tu cuenta en CasaLibros');
    expect(enviado().texto).toContain('en CasaLibros,');
  });

  it('un ORIGIN con barra final no duplica la barra', async () => {
    vi.stubEnv('ORIGIN', 'https://biblioteca.ejemplo.com/');
    await accion('enviarEnlace', { id: String(ana) });
    expect(enviado().texto).toContain('https://biblioteca.ejemplo.com/clave/');
  });

  it('si el envío falla no queda enlace vivo', async () => {
    correo.enviar.mockRejectedValue(new Error('535 no'));
    const registro = vi.spyOn(console, 'error').mockImplementation(() => {});
    const r = await accion('enviarEnlace', { id: String(ana) });
    expect(r.status).toBe(400);
    expect(await db.select().from(enlaceAcceso)).toHaveLength(0);
    registro.mockRestore();
  });

  it('a una cuenta desactivada no se envía', async () => {
    await db.update(usuario).set({ activo: false }).where(eq(usuario.id, ana));
    expect((await accion('enviarEnlace', { id: String(ana) })).status).toBe(400);
    expect(correo.enviar).not.toHaveBeenCalled();
  });

  it('un miembro no puede', async () => {
    expect((await accion('enviarEnlace', { id: String(ana) }, { rol: 'miembro' })).status).toBe(403);
    expect(correo.enviar).not.toHaveBeenCalled();
  });

  it('un alta sin contraseña envía el enlace', async () => {
    expect(await alta()).toEqual({ creado: 'Beto', enlaceDeAlta: true });
    expect(enviado().a).toBe('beto@ejemplo.com');
  });

  it('el correo de un alta no lleva la contraseña puesta', async () => {
    await alta({ password: 'secreta-del-alta-1' });
    expect(correo.enviar).not.toHaveBeenCalled();
    const [beto] = await db.select().from(usuario).where(eq(usuario.email, 'beto@ejemplo.com'));
    await accion('enviarEnlace', { id: String(beto.id) });
    expect(enviado().texto).not.toContain('secreta-del-alta-1');
  });

  it('si el envío del alta falla, la cuenta queda creada y se dice', async () => {
    correo.enviar.mockRejectedValue(new Error('535 no'));
    const registro = vi.spyOn(console, 'error').mockImplementation(() => {});
    const r = await alta();
    expect(r).toMatchObject({ creado: 'Beto' });
    expect(r.error).toBeTruthy();
    expect(await db.select().from(usuario).where(eq(usuario.email, 'beto@ejemplo.com'))).toHaveLength(1);
    registro.mockRestore();
  });

  it.each([
    ['sin SMTP', () => { correo.configurado = false; }],
    ['sin ORIGIN', () => { vi.stubEnv('ORIGIN', ''); }]
  ])('%s no se ofrece y el alta sigue exigiendo contraseña', async (_caso, apagar) => {
    apagar();
    const datos = await load({ locals: { usuario: { id: 999, rol: 'admin' } } } as unknown as Parameters<typeof load>[0]);
    expect(datos).toMatchObject({ puedeInvitar: false });
    expect((await alta()).status).toBe(400);
    expect((await accion('enviarEnlace', { id: String(ana) })).status).toBe(400);
    expect(correo.enviar).not.toHaveBeenCalled();
  });
});
