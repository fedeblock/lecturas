import { describe, it, expect, beforeEach } from 'vitest';
import { db } from '../../src/lib/server/db';
import { localizacion, usuario, obra, resena } from '../../src/lib/server/db/schema';
import {
  puntuar, borrarResena, miResena, resenasDeObra, promedioDeObra, conPromedio
} from '../../src/lib/server/social/resenas';
import type { Usuario } from '../../src/lib/server/auth/session';
import { limpiarTablas } from '../ayudas/db';

async function contexto() {
  const [casa] = await db.insert(localizacion).values({ nombre: 'Casa' }).returning();
  const [fede] = await db.insert(usuario).values({
    nombre: 'Fede', email: 'f@e.com', hashPassword: 'x', localizacionId: casa.id
  }).returning();
  const [ana] = await db.insert(usuario).values({
    nombre: 'Ana', email: 'a@e.com', hashPassword: 'x', localizacionId: casa.id
  }).returning();
  const [dune] = await db.insert(obra)
    .values({ tituloCanonico: 'Dune', tituloNorm: 'dune' }).returning();
  const [solaris] = await db.insert(obra)
    .values({ tituloCanonico: 'Solaris', tituloNorm: 'solaris' }).returning();

  return { fede: fede as Usuario, ana: ana as Usuario, dune, solaris };
}

describe('puntuar', () => {
  beforeEach(limpiarTablas);

  it('guarda el puntaje solo, sin texto', async () => {
    const { fede, dune } = await contexto();
    await puntuar(fede, { obraId: dune.id, puntaje: 4 });

    expect(await miResena(fede, dune.id)).toEqual({ puntaje: 4, texto: null });
  });

  it('el texto vacío se guarda como null y no como cadena vacía', async () => {
    const { fede, dune } = await contexto();
    await puntuar(fede, { obraId: dune.id, puntaje: 4, texto: '   ' });

    const [fila] = await db.select().from(resena);
    expect(fila.texto).toBeNull();
  });

  it('corregir la reseña pisa la fila y no crea una segunda', async () => {
    const { fede, dune } = await contexto();
    await puntuar(fede, { obraId: dune.id, puntaje: 2, texto: 'Me costó.' });
    await puntuar(fede, { obraId: dune.id, puntaje: 5, texto: 'Lo releí y era yo.' });

    // Es lo que distingue una reseña de una lectura: releer abre una lectura
    // nueva, corregirse no abre una reseña nueva.
    expect(await db.select().from(resena)).toHaveLength(1);
    expect(await miResena(fede, dune.id)).toEqual({ puntaje: 5, texto: 'Lo releí y era yo.' });
  });

  it('guardar sin texto sobre una reseña que lo tenía lo borra', async () => {
    const { fede, dune } = await contexto();
    await puntuar(fede, { obraId: dune.id, puntaje: 5, texto: 'Algo escrito.' });
    await puntuar(fede, { obraId: dune.id, puntaje: 5, texto: '' });

    expect(await miResena(fede, dune.id)).toEqual({ puntaje: 5, texto: null });
  });

  it('rechaza puntajes fuera de 1 a 5 antes de llegar al CHECK', async () => {
    const { fede, dune } = await contexto();
    const rango = 'El puntaje va de 1 a 5 estrellas.';

    await expect(puntuar(fede, { obraId: dune.id, puntaje: 0 })).rejects.toThrow(rango);
    await expect(puntuar(fede, { obraId: dune.id, puntaje: 6 })).rejects.toThrow(rango);
    await expect(puntuar(fede, { obraId: dune.id, puntaje: 3.5 })).rejects.toThrow(rango);
    expect(await db.select().from(resena)).toHaveLength(0);
  });

  it('rechaza un texto de más de 500 caracteres', async () => {
    const { fede, dune } = await contexto();
    await expect(
      puntuar(fede, { obraId: dune.id, puntaje: 4, texto: 'a'.repeat(501) })
    ).rejects.toThrow('no puede pasar de 500');
  });

  it('cada uno tiene la suya sobre la misma obra', async () => {
    const { fede, ana, dune } = await contexto();
    await puntuar(fede, { obraId: dune.id, puntaje: 5 });
    await puntuar(ana, { obraId: dune.id, puntaje: 2 });

    expect((await miResena(fede, dune.id))?.puntaje).toBe(5);
    expect((await miResena(ana, dune.id))?.puntaje).toBe(2);
  });
});

describe('borrarResena', () => {
  beforeEach(limpiarTablas);

  it('borra la propia y deja la de la otra persona', async () => {
    const { fede, ana, dune } = await contexto();
    await puntuar(fede, { obraId: dune.id, puntaje: 5 });
    await puntuar(ana, { obraId: dune.id, puntaje: 2 });

    expect(await borrarResena(fede, dune.id)).toBe(true);
    expect(await miResena(fede, dune.id)).toBeNull();
    expect((await miResena(ana, dune.id))?.puntaje).toBe(2);
  });

  it('no borra la de otro aunque llegue su obra en el formulario', async () => {
    const { fede, ana, dune } = await contexto();
    await puntuar(ana, { obraId: dune.id, puntaje: 2 });

    // Fede no tiene reseña de esta obra: el `usuario_id` del WHERE es la guarda,
    // y sin él este borrado se llevaría la de Ana.
    expect(await borrarResena(fede, dune.id)).toBe(false);
    expect(await db.select().from(resena)).toHaveLength(1);
  });
});

describe('resenasDeObra', () => {
  beforeEach(limpiarTablas);

  it('trae nombre y avatar, y pone la propia primero', async () => {
    const { fede, ana, dune } = await contexto();
    // Ana primero en el tiempo: sin el orden por «es mía», saldría arriba.
    await puntuar(ana, { obraId: dune.id, puntaje: 2, texto: 'No pude.' });
    await puntuar(fede, { obraId: dune.id, puntaje: 5 });

    const filas = await resenasDeObra(dune.id, fede.id);
    expect(filas.map((r) => r.nombre)).toEqual(['Fede', 'Ana']);
    expect(filas[1]).toMatchObject({ puntaje: 2, texto: 'No pude.', avatar: null });
  });

  it('no trae la contraseña de nadie', async () => {
    const { fede, dune } = await contexto();
    await puntuar(fede, { obraId: dune.id, puntaje: 5 });

    const [fila] = await resenasDeObra(dune.id, fede.id);
    expect(fila).not.toHaveProperty('hashPassword');
    expect(Object.keys(fila).sort()).toEqual(
      ['actualizada', 'avatar', 'creada', 'nombre', 'puntaje', 'texto', 'usuarioId']
    );
  });
});

describe('promedioDeObra', () => {
  beforeEach(limpiarTablas);

  it('es null cuando nadie la puntuó — y no un cero', async () => {
    const { dune } = await contexto();
    expect(await promedioDeObra(dune.id)).toBeNull();
  });

  it('promedia las reseñas de todas las cuentas', async () => {
    const { fede, ana, dune } = await contexto();
    await puntuar(fede, { obraId: dune.id, puntaje: 5 });
    await puntuar(ana, { obraId: dune.id, puntaje: 2 });

    const p = await promedioDeObra(dune.id);
    expect(p?.cuantas).toBe(2);
    expect(p?.media).toBeCloseTo(3.5, 5);
  });
});

describe('conPromedio', () => {
  beforeEach(limpiarTablas);

  it('le cuelga a cada ficha el promedio de SU obra, y null a las que no tienen', async () => {
    const { fede, ana, dune, solaris } = await contexto();
    await puntuar(fede, { obraId: dune.id, puntaje: 4 });
    await puntuar(ana, { obraId: dune.id, puntaje: 5 });

    const fichas = await conPromedio([{ obraId: dune.id }, { obraId: solaris.id }]);
    expect(fichas[0].resena?.cuantas).toBe(2);
    expect(fichas[0].resena?.media).toBeCloseTo(4.5, 5);
    expect(fichas[1].resena).toBeNull();
  });

  it('con una obra repetida —tres ediciones del mismo libro— da el mismo promedio', async () => {
    const { fede, dune } = await contexto();
    await puntuar(fede, { obraId: dune.id, puntaje: 3 });

    const fichas = await conPromedio([
      { obraId: dune.id, edicionId: 1 },
      { obraId: dune.id, edicionId: 2 }
    ]);
    expect(fichas.map((f) => f.resena?.media)).toEqual([3, 3]);
    // Y no pierde lo que ya traía la ficha.
    expect(fichas[1].edicionId).toBe(2);
  });

  it('con la lista vacía no consulta nada', async () => {
    expect(await conPromedio([])).toEqual([]);
  });
});
