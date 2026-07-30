import { describe, it, expect, beforeEach } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '../../src/lib/server/db';
import { localizacion, usuario, edicion, ejemplar, revisionDuplicado } from '../../src/lib/server/db/schema';
import { resolver, altaLibro, type LibroEntrante } from '../../src/lib/server/catalogo/resolver';
import { resolverRevision, revisionesPendientes } from '../../src/lib/server/admin/revision';
import { limpiarTablas } from '../ayudas/db';

const tomo1: LibroEntrante = {
  titulo: 'La comédie humaine Livre 1, Tome 1', autores: ['Honoré de Balzac'],
  idioma: 'fra', isbn: '1412175275', fuente: 'calibre'
};
const tomo4: LibroEntrante = { ...tomo1, titulo: 'La comédie humaine Livre 4' };

async function propietario() {
  const [casa] = await db.insert(localizacion).values({ nombre: 'Casa' }).returning();
  const [u] = await db.insert(usuario).values({
    nombre: 'Fede', email: 'f@e.com', hashPassword: 'x', rol: 'admin', localizacionId: casa.id
  }).returning();
  return u.id;
}

async function conflicto() {
  await altaLibro(tomo1, await resolver(tomo1));
  await altaLibro(tomo4, await resolver(tomo4));
  const [pendiente] = await revisionesPendientes();
  return pendiente;
}

describe('cola de revisión', () => {
  beforeEach(limpiarTablas);

  it('lista solo las revisiones sin resolver', async () => {
    await conflicto();
    expect(await revisionesPendientes()).toHaveLength(1);
  });

  it('separar crea una edición nueva pese al ISBN repetido', async () => {
    const p = await propietario();
    const pendiente = await conflicto();

    await resolverRevision(pendiente.id, { tipo: 'separar' }, p);

    const ediciones = await db.select().from(edicion);
    expect(ediciones).toHaveLength(2);
    // La segunda no puede llevar el mismo ISBN: el índice único lo impide.
    // Se guarda sin ISBN y queda anotada la razón.
    expect(ediciones.filter((e) => e.isbn13 !== null)).toHaveLength(1);
    expect(await revisionesPendientes()).toHaveLength(0);
  });

  it('fundir añade un ejemplar a la edición elegida sin crear otra', async () => {
    const p = await propietario();
    const pendiente = await conflicto();
    const candidato = pendiente.candidatos[0];

    await resolverRevision(pendiente.id, { tipo: 'fundir', edicionId: candidato.edicionId }, p);

    expect(await db.select().from(edicion)).toHaveLength(1);
    const ejemplares = await db.select().from(ejemplar).where(eq(ejemplar.edicionId, candidato.edicionId));
    expect(ejemplares.length).toBeGreaterThan(0);
    expect(await revisionesPendientes()).toHaveLength(0);
  });

  it('se niega a resolver dos veces la misma revisión', async () => {
    const p = await propietario();
    const pendiente = await conflicto();
    await resolverRevision(pendiente.id, { tipo: 'separar' }, p);
    await expect(resolverRevision(pendiente.id, { tipo: 'separar' }, p)).rejects.toThrow();
  });
});
