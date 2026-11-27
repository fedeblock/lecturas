import { beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '../../src/lib/server/db';
import { edicion, ejemplar } from '../../src/lib/server/db/schema';
import { editarEdicion } from '../../src/lib/server/catalogo/editar';
import { sincronizarCalibre } from '../../src/lib/server/calibre/sync';
import { crearLibreriaFixture } from '../ayudas/calibre-fixture';
import { contextoOpds } from '../ayudas/opds';
import { limpiarTablas } from '../ayudas/db';
beforeEach(limpiarTablas);
describe('adquisiciones reflejadas por el sync', () => {
  it('actualiza formatos de cada ejemplar aunque la edición comparta varios libros de Calibre', async () => {
    const { u, ed } = await contextoOpds();
    await db.insert(ejemplar).values({ edicionId: ed.id, propietarioId: u.id, tipo: 'digital', calibreBookId: 2, formatos: [{ formato: 'EPUB', bytes: 100 }] });
    await db.update(edicion).set({ actualizado: new Date('2020-01-01') }).where(eq(edicion.id, ed.id));
    const rutaLibreria = crearLibreriaFixture([1, 2].map(id => ({ id, title: 'Cien años', author: 'García Márquez', formats: id === 1 ? ['EPUB', 'PDF'] : [] })));
    await sincronizarCalibre({ rutaLibreria, propietarioId: u.id });
    const copias = await db.select().from(ejemplar).orderBy(ejemplar.id);
    expect(copias[0].formatos?.map(f => f.formato)).toEqual(['EPUB', 'PDF']);
    expect(copias[1].formatos).toEqual([]);
    const [despues] = await db.select().from(edicion).where(eq(edicion.id, ed.id));
    expect(despues.actualizado.getTime()).toBeGreaterThan(new Date('2020-01-01').getTime());
    await sincronizarCalibre({ rutaLibreria, propietarioId: u.id });
    const [igual] = await db.select().from(edicion).where(eq(edicion.id, ed.id));
    expect(igual.actualizado).toEqual(despues.actualizado);
  });
});

it('mueve la fecha por etiquetas y la conserva al repetir la misma biblioteca', async () => {
  const { u, ed } = await contextoOpds();
  const rutaLibreria = crearLibreriaFixture([{ id: 1, title: 'Cien años', author: 'García Márquez', formats: ['EPUB'], tags: ['Historia'] }]);
  await sincronizarCalibre({ rutaLibreria, propietarioId: u.id });
  await db.update(edicion).set({ actualizado: new Date('2020-01-01') }).where(eq(edicion.id, ed.id));
  const otra = crearLibreriaFixture([{ id: 1, title: 'Cien años', author: 'García Márquez', formats: ['EPUB'], tags: ['Memoria'] }]);
  await sincronizarCalibre({ rutaLibreria: otra, propietarioId: u.id });
  const [despues] = await db.select().from(edicion).where(eq(edicion.id, ed.id));
  expect(despues.actualizado.getTime()).toBeGreaterThan(new Date('2020-01-01').getTime());
  await sincronizarCalibre({ rutaLibreria: otra, propietarioId: u.id });
  const [igual] = await db.select().from(edicion).where(eq(edicion.id, ed.id));
  expect(igual.actualizado).toEqual(despues.actualizado);
});

it('mueve la fecha al añadir otra adquisición y al borrar la elegida conservando otra', async () => {
  const { u, ed } = await contextoOpds();
  const primero = crearLibreriaFixture([{ id: 1, title: 'Cien años', author: 'García Márquez', formats: ['EPUB'] }]);
  await sincronizarCalibre({ rutaLibreria: primero, propietarioId: u.id });
  await db.update(edicion).set({ actualizado: new Date('2020-01-01') }).where(eq(edicion.id, ed.id));
  const otro = crearLibreriaFixture([1, 2].map(id => ({ id, title: 'Cien años', author: 'García Márquez', formats: id === 1 ? ['EPUB'] : ['PDF'] })));
  await sincronizarCalibre({ rutaLibreria: otro, propietarioId: u.id });
  const [alta] = await db.select().from(edicion).where(eq(edicion.id, ed.id));
  expect(alta.actualizado.getTime()).toBeGreaterThan(new Date('2020-01-01').getTime());
  await db.update(edicion).set({ actualizado: new Date('2020-01-01') }).where(eq(edicion.id, ed.id));
  const segundo = crearLibreriaFixture([{ id: 2, title: 'Cien años', author: 'García Márquez', formats: ['PDF'] }]);
  await sincronizarCalibre({ rutaLibreria: segundo, propietarioId: u.id });
  const [baja] = await db.select().from(edicion).where(eq(edicion.id, ed.id));
  expect(baja.actualizado.getTime()).toBeGreaterThan(new Date('2020-01-01').getTime());
  expect((await db.select().from(ejemplar)).map(e => e.calibreBookId)).toEqual([2]);
});

it('avanza por etiquetas solamente y conserva la fecha en una corrida idéntica', async () => {
  const { u, ed } = await contextoOpds();
  const libro = { id: 1, title: 'Cien años', author: 'García Márquez', formats: ['EPUB'] };
  await sincronizarCalibre({ rutaLibreria: crearLibreriaFixture([libro]), propietarioId: u.id });
  await db.update(edicion).set({ actualizado: new Date('2020-01-01') }).where(eq(edicion.id, ed.id));
  const rutaLibreria = crearLibreriaFixture([{ ...libro, tags: ['Nuevo'] }]);
  await sincronizarCalibre({ rutaLibreria, propietarioId: u.id });
  const [cambio] = await db.select().from(edicion).where(eq(edicion.id, ed.id));
  expect(cambio.actualizado.getTime()).toBeGreaterThan(new Date('2020-01-01').getTime());
  await sincronizarCalibre({ rutaLibreria, propietarioId: u.id });
  const [igual] = await db.select().from(edicion).where(eq(edicion.id, ed.id));
  expect(igual.actualizado).toEqual(cambio.actualizado);
});
it('cambiar autores desde una edición hermana mueve también la fecha del ebook', async () => {
  const { u, o, ed } = await contextoOpds();
  const [hermana] = await db.insert(edicion).values({ obraId: o.id, titulo: 'One hundred years', tituloNorm: 'one hundred years', idioma: 'eng' }).returning();
  await db.insert(ejemplar).values({ edicionId: hermana.id, propietarioId: u.id, tipo: 'fisico' });
  await db.update(edicion).set({ actualizado: new Date('2020-01-01') }).where(eq(edicion.id, ed.id));
  await editarEdicion(hermana.id, { titulo: hermana.titulo, autores: ['Otro autor'] });
  const [cambio] = await db.select().from(edicion).where(eq(edicion.id, ed.id));
  expect(cambio.actualizado.getTime()).toBeGreaterThan(new Date('2020-01-01').getTime());
  expect(cambio.autoresTexto).toBe('Otro autor');
});

it('repara formatos heredados aunque el espejo ya tenga la misma huella', async () => {
  const {u,ed,ej}=await contextoOpds();
  const [otro]=await db.insert(ejemplar).values({edicionId:ed.id,propietarioId:u.id,tipo:'digital',calibreBookId:2,formatos:[{formato:'EPUB',bytes:100}]}).returning();
  const rutaLibreria=crearLibreriaFixture([1,2].map(id=>({id,title:'Cien años',author:'García Márquez',formats:id===1?['EPUB','PDF']:[]})));
  await sincronizarCalibre({rutaLibreria,propietarioId:u.id});
  // Estado que dejó la versión anterior: huella confirmada, formatos obsoletos.
  for(const id of [ej.id,otro.id]) await db.update(ejemplar).set({formatos:[{formato:'EPUB',bytes:100}]}).where(eq(ejemplar.id,id));
  await db.update(edicion).set({actualizado:new Date('2020-01-01')}).where(eq(edicion.id,ed.id));
  await sincronizarCalibre({rutaLibreria,propietarioId:u.id});
  const copias=await db.select().from(ejemplar).orderBy(ejemplar.id);
  expect(copias[0].formatos?.map(f=>f.formato)).toEqual(['EPUB','PDF']);expect(copias[1].formatos).toEqual([]);
  const [cambio]=await db.select().from(edicion).where(eq(edicion.id,ed.id));
  expect(cambio.actualizado.getTime()).toBeGreaterThan(new Date('2020-01-01').getTime());
  await sincronizarCalibre({rutaLibreria,propietarioId:u.id});
  const [igual]=await db.select().from(edicion).where(eq(edicion.id,ed.id));expect(igual.actualizado).toEqual(cambio.actualizado);
});
