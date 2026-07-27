import { describe, it, expect, beforeEach } from 'vitest';
import { db } from '../../src/lib/server/db';
import { hogar, usuario, ubicacion } from '../../src/lib/server/db/schema';
import { limpiarTablas } from '../ayudas/db';

describe('esquema de autenticación', () => {
  beforeEach(limpiarTablas);

  it('crea un hogar con ubicaciones y usuarios', async () => {
    const [casa] = await db.insert(hogar).values({ nombre: 'Casa de Fede' }).returning();

    const [fede] = await db.insert(usuario).values({
      nombre: 'Fede', email: 'fede@ejemplo.com',
      hashPassword: 'x', rol: 'admin', hogarId: casa.id
    }).returning();

    const [estante] = await db.insert(ubicacion).values({
      hogarId: casa.id, nombre: 'Living, estante 3', orden: 1
    }).returning();

    expect(fede.rol).toBe('admin');
    expect(fede.activo).toBe(true);
    expect(estante.hogarId).toBe(casa.id);
  });

  it('rechaza dos usuarios con el mismo email', async () => {
    const [casa] = await db.insert(hogar).values({ nombre: 'Casa' }).returning();
    const base = { nombre: 'A', email: 'dup@ejemplo.com', hashPassword: 'x', hogarId: casa.id };
    await db.insert(usuario).values(base);
    await expect(db.insert(usuario).values({ ...base, nombre: 'B' })).rejects.toThrow();
  });

  it('asigna rol miembro por defecto', async () => {
    const [casa] = await db.insert(hogar).values({ nombre: 'Casa' }).returning();
    const [u] = await db.insert(usuario).values({
      nombre: 'Ana', email: 'ana@ejemplo.com', hashPassword: 'x', hogarId: casa.id
    }).returning();
    expect(u.rol).toBe('miembro');
  });
});
