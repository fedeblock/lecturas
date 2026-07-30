import { describe, it, expect, beforeEach } from 'vitest';
import { db } from '../../src/lib/server/db';
import { localizacion, usuario, sitio } from '../../src/lib/server/db/schema';
import { limpiarTablas } from '../ayudas/db';

describe('esquema de autenticación', () => {
  beforeEach(limpiarTablas);

  it('crea una localización con sitios y usuarios', async () => {
    const [casa] = await db.insert(localizacion).values({ nombre: 'Casa de Fede' }).returning();

    const [fede] = await db.insert(usuario).values({
      nombre: 'Fede', email: 'fede@ejemplo.com',
      hashPassword: 'x', rol: 'admin', localizacionId: casa.id
    }).returning();

    const [estante] = await db.insert(sitio).values({
      localizacionId: casa.id, nombre: 'Living, estante 3', orden: 1
    }).returning();

    expect(fede.rol).toBe('admin');
    expect(fede.activo).toBe(true);
    expect(estante.localizacionId).toBe(casa.id);
  });

  it('rechaza dos usuarios con el mismo email', async () => {
    const [casa] = await db.insert(localizacion).values({ nombre: 'Casa' }).returning();
    const base = { nombre: 'A', email: 'dup@ejemplo.com', hashPassword: 'x', localizacionId: casa.id };
    await db.insert(usuario).values(base);
    await expect(db.insert(usuario).values({ ...base, nombre: 'B' })).rejects.toThrow();
  });

  it('asigna rol miembro por defecto', async () => {
    const [casa] = await db.insert(localizacion).values({ nombre: 'Casa' }).returning();
    const [u] = await db.insert(usuario).values({
      nombre: 'Ana', email: 'ana@ejemplo.com', hashPassword: 'x', localizacionId: casa.id
    }).returning();
    expect(u.rol).toBe('miembro');
  });
});
