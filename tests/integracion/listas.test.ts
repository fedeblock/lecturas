import { describe, it, expect, beforeEach } from 'vitest';
import { db } from '../../src/lib/server/db';
import { localizacion, usuario, obra } from '../../src/lib/server/db/schema';
import {
  crearLista, agregarALista, quitarDeLista, listasVisibles, verLista
} from '../../src/lib/server/social/listas';
import { limpiarTablas } from '../ayudas/db';

async function contexto() {
  const [casa] = await db.insert(localizacion).values({ nombre: 'Casa' }).returning();
  const [fede] = await db.insert(usuario).values({
    nombre: 'Fede', email: 'f@e.com', hashPassword: 'x', localizacionId: casa.id
  }).returning();
  const [ana] = await db.insert(usuario).values({
    nombre: 'Ana', email: 'a@e.com', hashPassword: 'x', localizacionId: casa.id
  }).returning();
  const [dune] = await db.insert(obra).values({ tituloCanonico: 'Dune', tituloNorm: 'dune' }).returning();
  const [rayuela] = await db.insert(obra).values({ tituloCanonico: 'Rayuela', tituloNorm: 'rayuela' }).returning();
  return { fede, ana, dune, rayuela };
}

describe('listas', () => {
  beforeEach(limpiarTablas);

  it('crea una lista privada y no colaborativa por defecto', async () => {
    const { fede } = await contexto();
    const l = await crearLista(fede.id, 'Pendientes');
    expect(l.visibilidad).toBe('privada');
    expect(l.colaborativa).toBe(false);
  });

  it('oculta las listas privadas ajenas y muestra las familiares', async () => {
    const { fede, ana } = await contexto();
    await crearLista(fede.id, 'Secreta');
    await crearLista(fede.id, 'Para todos', { visibilidad: 'familia' });

    expect(await listasVisibles(fede.id)).toHaveLength(2);
    const paraAna = await listasVisibles(ana.id);
    expect(paraAna).toHaveLength(1);
    expect(paraAna[0].nombre).toBe('Para todos');
  });

  it('el propietario agrega libros a su lista', async () => {
    const { fede, dune } = await contexto();
    const l = await crearLista(fede.id, 'Pendientes');
    await agregarALista(fede, l.id, dune.id);
    const vista = await verLista(fede, l.id);
    expect(vista!.items).toHaveLength(1);
    expect(vista!.items[0].titulo).toBe('Dune');
  });

  it('otro usuario NO puede agregar a una lista no colaborativa', async () => {
    const { fede, ana, dune } = await contexto();
    const l = await crearLista(fede.id, 'Mía', { visibilidad: 'familia' });
    await expect(agregarALista(ana, l.id, dune.id)).rejects.toThrow();
  });

  it('otro usuario SÍ puede agregar a una lista colaborativa', async () => {
    const { fede, ana, dune } = await contexto();
    const l = await crearLista(fede.id, 'Verano', { visibilidad: 'familia', colaborativa: true });
    await agregarALista(ana, l.id, dune.id);

    const vista = await verLista(fede, l.id);
    expect(vista!.items).toHaveLength(1);
    // Se registra quién lo agregó: es lo que hace útil una lista colaborativa.
    expect(vista!.items[0].agregadoPor).toBe('Ana');
  });

  it('no permite agregar a una lista privada ajena aunque sea colaborativa', async () => {
    const { fede, ana, dune } = await contexto();
    const l = await crearLista(fede.id, 'Privada', { visibilidad: 'privada', colaborativa: true });
    await expect(agregarALista(ana, l.id, dune.id)).rejects.toThrow();
  });

  it('ignora el duplicado al agregar dos veces la misma obra', async () => {
    const { fede, dune } = await contexto();
    const l = await crearLista(fede.id, 'Pendientes');
    await agregarALista(fede, l.id, dune.id);
    await agregarALista(fede, l.id, dune.id);
    expect((await verLista(fede, l.id))!.items).toHaveLength(1);
  });

  it('cada quien puede quitar lo que agregó; el dueño puede quitar todo', async () => {
    const { fede, ana, dune, rayuela } = await contexto();
    const l = await crearLista(fede.id, 'Verano', { visibilidad: 'familia', colaborativa: true });
    await agregarALista(fede, l.id, dune.id);
    await agregarALista(ana, l.id, rayuela.id);

    await expect(quitarDeLista(ana, l.id, dune.id)).rejects.toThrow();
    await expect(quitarDeLista(ana, l.id, rayuela.id)).resolves.toBeUndefined();
    await expect(quitarDeLista(fede, l.id, dune.id)).resolves.toBeUndefined();
  });

  it('devuelve null al mirar una lista privada ajena', async () => {
    const { fede, ana } = await contexto();
    const l = await crearLista(fede.id, 'Secreta');
    expect(await verLista(ana, l.id)).toBeNull();
  });

  it('no revela si un libro está en una lista privada ajena', async () => {
    const { fede, ana, dune, rayuela } = await contexto();
    const l = await crearLista(fede.id, 'Privada');
    await agregarALista(fede, l.id, dune.id);

    // Intenta quitar un libro que SÍ existe y uno que NO existe.
    // Ambos deben fallar con el MISMO mensaje, sin revelar si existe.
    let errorExistente: string | undefined;
    let errorInexistente: string | undefined;

    try {
      await quitarDeLista(ana, l.id, dune.id);
    } catch (e) {
      errorExistente = (e as Error).message;
    }

    try {
      await quitarDeLista(ana, l.id, rayuela.id);
    } catch (e) {
      errorInexistente = (e as Error).message;
    }

    // El mismo error en ambos casos verifica que no hay oráculo de pertenencia.
    expect(errorExistente).toBe(errorInexistente);
  });
});
