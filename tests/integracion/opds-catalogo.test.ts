import { beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '../../src/lib/server/db';
import { edicion, ejemplar } from '../../src/lib/server/db/schema';
import { listarPublicaciones, obtenerPublicacion, listarAutores, listarEtiquetas } from '../../src/lib/server/lectores/catalogo';
import { limpiarTablas } from '../ayudas/db';
import { contextoOpds } from '../ayudas/opds';
const consulta = { pagina: 1, porPagina: 50 as const, orden: 'titulo' as const };
beforeEach(limpiarTablas);
describe('catálogo compartido de lectores', () => {
  it('agrupa por edición y elige un ejemplar por formato sin perder tamaños cero', async () => {
    const { u, ed, ej } = await contextoOpds();
    await db.insert(ejemplar).values([
      { edicionId: ed.id, propietarioId: u.id, calibreBookId: 2, tipo: 'digital', formatos: [{ formato: 'EPUB', bytes: 200 }, { formato: 'PDF', bytes: 0 }] },
      { edicionId: ed.id, propietarioId: u.id, tipo: 'fisico' }
    ]);
    const lista = await listarPublicaciones(consulta);
    expect(lista.total).toBe(1); expect(lista.publicaciones).toHaveLength(1);
    const p = lista.publicaciones[0];
    expect(p.autores).toEqual([{ id: 1, nombre: 'García Márquez' }]);
    expect(p.adquisiciones).toEqual([
      { ejemplarId: ej.id, formato: 'EPUB', tipo: 'application/epub+zip', bytes: 100 },
      { ejemplarId: ej.id + 1, formato: 'PDF', tipo: 'application/pdf', bytes: 0 }
    ]);
    expect(await obtenerPublicacion(ed.id)).toEqual(p);
    expect((await listarAutores(1)).entradas).toEqual([{ id: 1, nombre: 'García Márquez', cantidad: 1 }]);
    expect((await listarEtiquetas(1)).entradas).toEqual([{ id: 1, nombre: 'Novela', cantidad: 1 }]);
  });
  it('excluye físicos, formatos desconocidos y retirados también del detalle y los índices', async () => {
    const { ed, ej } = await contextoOpds();
    await db.update(ejemplar).set({ formatos: [{ formato: 'XYZ', bytes: 10 }] }).where(eq(ejemplar.id, ej.id));
    expect((await listarPublicaciones(consulta)).total).toBe(0);
    expect(await obtenerPublicacion(ed.id)).toBeNull();
    expect((await listarAutores(1)).total).toBe(0);
    await db.update(ejemplar).set({ formatos: [{ formato: 'EPUB', bytes: null }], retiradoEn: new Date() }).where(eq(ejemplar.id, ej.id));
    expect((await listarPublicaciones(consulta)).total).toBe(0);
  });
  it('pagina con desempate por ID y filtra antes del límite', async () => {
    const { u, o } = await contextoOpds();
    const eds = await db.insert(edicion).values(Array.from({ length: 51 }, (_, i) => ({ obraId: o.id, titulo: 'Igual', tituloNorm: 'igual', idioma: i === 50 ? 'eng' : 'spa' }))).returning();
    await db.insert(ejemplar).values(eds.map((ed, i) => ({ edicionId: ed.id, propietarioId: u.id, tipo: 'digital' as const, calibreBookId: i + 2, formatos: [{ formato: 'EPUB', bytes: null }] })));
    const p1 = await listarPublicaciones(consulta), p2 = await listarPublicaciones({ ...consulta, pagina: 2 });
    expect(p1.total).toBe(52); expect(p1.publicaciones).toHaveLength(50); expect(p2.publicaciones).toHaveLength(2);
    expect(new Set([...p1.publicaciones, ...p2.publicaciones].map(p => p.edicionId)).size).toBe(52);
    expect((await listarPublicaciones({ ...consulta, porPagina: 20 })).publicaciones).toHaveLength(20);
    expect((await listarPublicaciones({ ...consulta, q: 'garcia' })).total).toBe(1);
    expect((await listarPublicaciones({ ...consulta, q: '' })).total).toBe(0);
    expect((await listarPublicaciones({ ...consulta, pagina: Number.MAX_SAFE_INTEGER })).publicaciones).toEqual([]);
    expect((await listarPublicaciones({ ...consulta, autorId: 1 })).total).toBe(52);
    expect((await listarPublicaciones({ ...consulta, etiquetaId: 1 })).total).toBe(1);
  });
});

it('raíz e índices usan la misma fecha global incluso con una edición sin autores ni etiquetas', async () => {
  const {u,ed}=await contextoOpds();
  await db.update(edicion).set({actualizado:new Date('2020-01-01')}).where(eq(edicion.id,ed.id));
  const {obra}=await import('../../src/lib/server/db/schema');
  const [o]=await db.insert(obra).values({tituloCanonico:'Sin autor',tituloNorm:'sin autor'}).returning();
  const fecha=new Date('2026-11-26T10:00:00Z');
  const [e]=await db.insert(edicion).values({obraId:o.id,titulo:'Sin autor',tituloNorm:'sin autor',idioma:'spa',actualizado:fecha}).returning();
  await db.insert(ejemplar).values({edicionId:e.id,propietarioId:u.id,tipo:'digital',calibreBookId:2,formatos:[{formato:'EPUB',bytes:100}]});
  expect((await listarAutores(1)).actualizado).toEqual(fecha);expect((await listarEtiquetas(1)).actualizado).toEqual(fecha);
});
