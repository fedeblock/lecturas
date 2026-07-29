import { describe, it, expect, beforeEach } from 'vitest';
import { sql } from 'drizzle-orm';
import { db } from '../../src/lib/server/db';
import { hogar, usuario, obra, type Visibilidad } from '../../src/lib/server/db/schema';
import {
  crearLista, agregarALista, listasVisibles,
  borrarLista, editarLista, etiquetasDeLista, resumenBorrado
} from '../../src/lib/server/social/listas';
import { limpiarTablas } from '../ayudas/db';

describe('esquema de listas editables', () => {
  beforeEach(limpiarTablas);

  it('tiene el vocabulario de etiquetas de lista, separado del de Calibre', async () => {
    const filas = await db.execute(sql`
      select tablename from pg_tables
      where schemaname = 'public' and tablename in ('etiqueta_lista', 'lista_etiqueta', 'tag')
      order by 1
    `);
    expect(filas.map((f) => f.tablename)).toEqual(['etiqueta_lista', 'lista_etiqueta', 'tag']);
  });

  it('no deja dos etiquetas de lista con el mismo nombre normalizado', async () => {
    await db.execute(sql`insert into etiqueta_lista (nombre, nombre_norm) values ('Regalos', 'regalos')`);
    await expect(
      db.execute(sql`insert into etiqueta_lista (nombre, nombre_norm) values ('regalos', 'regalos')`)
    ).rejects.toThrow();
  });
});

describe('borrar y editar listas', () => {
  beforeEach(limpiarTablas);

  async function unaLista(opciones: { colaborativa?: boolean; visibilidad?: Visibilidad } = {}) {
    const [casa] = await db.insert(hogar).values({ nombre: 'Casa' }).returning();
    const [fede] = await db.insert(usuario).values({
      nombre: 'Fede', email: 'f@e.com', hashPassword: 'x', hogarId: casa.id
    }).returning();
    const [ana] = await db.insert(usuario).values({
      nombre: 'Ana', email: 'a@e.com', hashPassword: 'x', hogarId: casa.id
    }).returning();

    const [obra1] = await db.insert(obra)
      .values({ tituloCanonico: 'Dune', tituloNorm: 'dune' }).returning();
    const [obra2] = await db.insert(obra)
      .values({ tituloCanonico: 'Rayuela', tituloNorm: 'rayuela' }).returning();

    const l = await crearLista(fede.id, 'Para el verano', opciones);
    return { fede, ana, lista: l, obra1, obra2 };
  }

  it('el dueño puede borrar su lista, y con ella sus ítems', async () => {
    const { fede, lista: l, obra1 } = await unaLista();
    await agregarALista(fede, l.id, obra1.id);
    await borrarLista(fede, l.id);
    expect(await listasVisibles(fede.id)).toEqual([]);
    const items = await db.execute(sql`select count(*) as n from lista_item`);
    expect(Number(items[0].n)).toBe(0);
  });

  it('el dueño puede borrarla AUNQUE sea colaborativa y tenga libros de otros', async () => {
    // Es el pedido explícito: colaborar es agregar libros, no impedir que el
    // dueño disponga de su lista.
    const { fede, ana, lista: l, obra1 } = await unaLista({ colaborativa: true, visibilidad: 'familia' });
    await agregarALista(ana, l.id, obra1.id);
    await expect(borrarLista(fede, l.id)).resolves.toBeDefined();
  });

  it('un colaborador NO puede borrar la lista ajena', async () => {
    const { ana, lista: l } = await unaLista({ colaborativa: true, visibilidad: 'familia' });
    await expect(borrarLista(ana, l.id)).rejects.toThrow();
  });

  it('borrar devuelve la imagen que había, para poder borrar el fichero', async () => {
    // Sin esto el fichero queda huérfano en el volumen para siempre.
    const { fede, lista: l } = await unaLista();
    await db.execute(sql`update lista set imagen_ruta = 'abc123.webp' where id = ${l.id}`);
    expect(await borrarLista(fede, l.id)).toEqual({ imagenRuta: 'abc123.webp' });
  });

  it('el dueño edita nombre, descripción, visibilidad y colaborativa', async () => {
    const { fede, lista: l } = await unaLista();
    const editada = await editarLista(fede, l.id, {
      nombre: 'Para el invierno', descripcion: 'Novela negra',
      visibilidad: 'familia', colaborativa: true
    });
    expect(editada).toMatchObject({
      nombre: 'Para el invierno', descripcion: 'Novela negra',
      visibilidad: 'familia', colaborativa: true
    });
  });

  it('un colaborador NO puede editar la lista ajena', async () => {
    const { ana, lista: l } = await unaLista({ colaborativa: true, visibilidad: 'familia' });
    await expect(editarLista(ana, l.id, { nombre: 'Mía ahora' })).rejects.toThrow();
  });

  it('rechaza un nombre vacío en vez de dejar la lista sin nombre', async () => {
    const { fede, lista: l } = await unaLista();
    await expect(editarLista(fede, l.id, { nombre: '   ' })).rejects.toThrow();
  });

  it('reutiliza una etiqueta existente en vez de duplicarla', async () => {
    const { fede, ana, lista: l } = await unaLista();
    const otra = await crearLista(ana.id, 'Otra');
    await editarLista(fede, l.id, { nombre: 'A', etiquetas: ['Regalos', 'Playa'] });
    // Distinta caja, misma etiqueta: el vocabulario se normaliza.
    await editarLista(ana, otra.id, { nombre: 'B', etiquetas: ['regalos'] });

    const total = await db.execute(sql`select count(*) as n from etiqueta_lista`);
    expect(Number(total[0].n)).toBe(2);
    expect((await etiquetasDeLista(otra.id)).map((e) => e.nombre)).toEqual(['Regalos']);
  });

  it('editar las etiquetas reemplaza el conjunto, no lo acumula', async () => {
    const { fede, lista: l } = await unaLista();
    await editarLista(fede, l.id, { nombre: 'A', etiquetas: ['Playa', 'Verano'] });
    await editarLista(fede, l.id, { nombre: 'A', etiquetas: ['Playa'] });
    expect((await etiquetasDeLista(l.id)).map((e) => e.nombre)).toEqual(['Playa']);
  });

  it('el resumen del aviso cuenta los ítems de OTROS, con sus nombres', async () => {
    // El aviso tiene que decir qué se destruye con números concretos: en una
    // colaborativa lo que se pierde es trabajo de otra persona.
    const { fede, ana, lista: l, obra1, obra2 } = await unaLista({ colaborativa: true, visibilidad: 'familia' });
    await agregarALista(fede, l.id, obra1.id);
    await agregarALista(ana, l.id, obra2.id);

    expect(await resumenBorrado(l.id, fede.id)).toEqual({
      items: 2, deOtros: 1, nombresDeOtros: ['Ana']
    });
  });

  it('el resumen de una lista vacía no inventa una consecuencia', async () => {
    const { fede, lista: l } = await unaLista();
    expect(await resumenBorrado(l.id, fede.id)).toEqual({
      items: 0, deOtros: 0, nombresDeOtros: []
    });
  });
});
