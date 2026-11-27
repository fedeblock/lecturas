import { beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '../../src/lib/server/db';
import { localizacion, usuario, opdsCredencial } from '../../src/lib/server/db/schema';
import { limpiarTablas } from '../ayudas/db';
import { crearCredencial, listarCredenciales, revocarCredencial, validarCredencial } from '../../src/lib/server/opds/credenciales';
import { autenticarOpds, esRutaOpds } from '../../src/lib/server/opds/acceso';

async function contexto() {
  const [casa] = await db.insert(localizacion).values({ nombre: 'Casa' }).returning();
  return db.insert(usuario).values(['ana', 'fede'].map(nombre => ({
    nombre, email: `${nombre}@ejemplo.com`, hashPassword: 'x', localizacionId: casa.id
  }))).returning();
}
const pedido = (email: string, clave: string) => new Request('https://libros.test/opds', {
  headers: { authorization: 'Basic ' + Buffer.from(`${email}:${clave}`).toString('base64') }
});
beforeEach(limpiarTablas);
describe('credenciales privadas OPDS', () => {
  it('muestra el secreto una vez y autentica el dispositivo sin contraseña de la cuenta', async () => {
    const [ana] = await contexto();
    const creada = await crearCredencial(ana.id, ' Kobo ');
    expect(creada.clave).toMatch(/^opds_[A-Za-z0-9_-]{43}$/);
    const [guardada] = await db.select().from(opdsCredencial).where(eq(opdsCredencial.id, creada.id));
    expect(guardada.hashClave).toMatch(/^[a-f0-9]{64}$/);
    expect(Object.values(guardada).includes(creada.clave)).toBe(false);
    const lista = await listarCredenciales(ana.id);
    expect(lista).toHaveLength(1);
    expect(lista[0]).toMatchObject({ id: creada.id, nombre: 'Kobo' });
    expect(JSON.stringify(lista)).not.toContain(creada.clave);
    expect(Object.keys(lista[0]).sort()).toEqual(['creado', 'id', 'nombre']);
    expect((await validarCredencial(' ANA@ejemplo.com ', creada.clave))?.id).toBe(ana.id);
    expect((await autenticarOpds(pedido(ana.email, creada.clave)))?.id).toBe(ana.id);
    expect(await validarCredencial(ana.email, 'x')).toBeNull();
  });
  it('revoca solo el dispositivo propio y conserva los otros', async () => {
    const [ana, fede] = await contexto();
    const kobo = await crearCredencial(ana.id, 'Kobo');
    const kindle = await crearCredencial(ana.id, 'Kindle');
    await expect(revocarCredencial(fede.id, kobo.id)).rejects.toThrow();
    await revocarCredencial(ana.id, kobo.id);
    expect(await validarCredencial(ana.email, kobo.clave)).toBeNull();
    expect((await validarCredencial(ana.email, kindle.clave))?.id).toBe(ana.id);
    expect(await validarCredencial(fede.email, kindle.clave)).toBeNull();
  });
  it('rechaza cuentas inactivas y cabeceras malformadas', async () => {
    const [ana] = await contexto(); const c = await crearCredencial(ana.id, 'Kobo');
    await db.update(usuario).set({ activo: false }).where(eq(usuario.id, ana.id));
    expect(await validarCredencial(ana.email, c.clave)).toBeNull();
    for (const authorization of ['Basic !!!', 'Bearer x', 'Basic ' + Buffer.from('sin-separador').toString('base64')]) {
      expect(await autenticarOpds(new Request('https://x/opds', { headers: { authorization } }))).toBeNull();
    }
  });
  it('limita nombres y serializa el límite de diez claves por cuenta', async () => {
    const [ana] = await contexto();
    for (const nombre of ['', '  ', 'x'.repeat(81)]) await expect(crearCredencial(ana.id, nombre)).rejects.toThrow();
    const creadas = await Promise.allSettled(Array.from({length: 11}, (_, i) => crearCredencial(ana.id, `Lector ${i}`)));
    expect(creadas.filter(c => c.status === 'fulfilled')).toHaveLength(10);
    expect(creadas.filter(c => c.status === 'rejected')).toHaveLength(1);
    const [primera] = await listarCredenciales(ana.id); await revocarCredencial(ana.id, primera.id);
    await expect(crearCredencial(ana.id, 'Nueva')).resolves.toHaveProperty('clave');
  });
  it('delimita exactamente el ámbito OPDS', () => {
    expect(['/opds', '/opds/libros'].map(esRutaOpds)).toEqual([true, true]);
    expect(['/', '/perfil', '/opds-otro', '/obra/1'].map(esRutaOpds)).toEqual([false, false, false, false]);
  });
});
