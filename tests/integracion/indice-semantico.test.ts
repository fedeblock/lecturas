import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { db } from '../../src/lib/server/db';
import {
  autor,
  edicion,
  edicionTag,
  fragmentoSemantico,
  goodreadsObra,
  obra,
  obraAutor,
  serie,
  tag
} from '../../src/lib/server/db/schema';
import * as indiceSemantico from '../../src/lib/server/busqueda/indice-semantico';
import type { ClienteEmbeddings } from '../../src/lib/server/busqueda/openrouter-embeddings';

const ESPACIO = 'openai/text-embedding-3-small:dimensions=1024:chunks=v1';

function crearCliente(espacio = ESPACIO) {
  const llamadas: string[][] = [];
  const cliente: ClienteEmbeddings = {
    modelo: 'openai/text-embedding-3-small',
    espacio,
    dimensiones: 1024,
    async embed(textos) {
      llamadas.push([...textos]);
      return textos.map(() => Array(1024).fill(0.1));
    }
  };
  return { cliente, llamadas };
}

async function crearDune(sinopsis = 'Arrakis es un planeta desértico.') {
  const sufijo = randomUUID();
  const [saga] = await db.insert(serie).values({
    nombre: `Dune ${sufijo}`,
    nombreNorm: `dune ${sufijo}`
  }).returning();
  const [libro] = await db.insert(obra).values({
    tituloCanonico: 'Dune',
    tituloNorm: `dune ${sufijo}`,
    serieId: saga.id,
    serieNum: '1'
  }).returning();
  const autores = await db.insert(autor).values([
    { nombre: `Frank Herbert ${sufijo}`, nombreNorm: `frank herbert ${sufijo}` },
    { nombre: `Brian Herbert ${sufijo}`, nombreNorm: `brian herbert ${sufijo}` }
  ]).returning();
  await db.insert(obraAutor).values([
    { obraId: libro.id, autorId: autores[1].id, orden: 1 },
    { obraId: libro.id, autorId: autores[0].id, orden: 0 }
  ]);
  const [publicacion] = await db.insert(edicion).values({
    obraId: libro.id,
    titulo: 'Dune',
    tituloNorm: `dune ${sufijo}`,
    idioma: 'eng',
    isbn13: `isbn-${sufijo}`,
    editorial: 'Ace',
    anio: 1965,
    paginas: 412,
    sinopsis
  }).returning();
  const [tema] = await db.insert(tag).values({ nombre: `Ecología ${sufijo}` }).returning();
  await db.insert(edicionTag).values({ edicionId: publicacion.id, tagId: tema.id });
  await db.insert(goodreadsObra).values({
    obraId: libro.id,
    edicionId: publicacion.id,
    estado: 'ok',
    generos: ['Science Fiction', 'Political fiction'],
    serieTitulo: 'Dune'
  });
  return { edicionId: publicacion.id, sufijo };
}

async function fragmentosDe(edicionId: number, espacio = ESPACIO) {
  return db.select().from(fragmentoSemantico).where(and(
    eq(fragmentoSemantico.edicionId, edicionId),
    eq(fragmentoSemantico.espacio, espacio)
  ));
}

async function crearEdicionConAutoria(opciones: {
  autorCanonico: string;
  autoresTexto: string | null;
}) {
  const sufijo = randomUUID();
  const [libro] = await db.insert(obra).values({
    tituloCanonico: `Libro de autoría ${sufijo}`,
    tituloNorm: `libro autoria ${sufijo}`
  }).returning();
  const [escritor] = await db.insert(autor).values({
    nombre: opciones.autorCanonico,
    nombreNorm: `${opciones.autorCanonico.toLowerCase()} ${sufijo}`
  }).returning();
  await db.insert(obraAutor).values({
    obraId: libro.id,
    autorId: escritor.id,
    orden: 0
  });
  const [publicacion] = await db.insert(edicion).values({
    obraId: libro.id,
    titulo: `Edición de autoría ${sufijo}`,
    tituloNorm: `edicion autoria ${sufijo}`,
    autoresTexto: opciones.autoresTexto
  }).returning();
  return publicacion.id;
}

describe('índice semántico por fragmentos', () => {
  it('genera identidad, temas, editorial y sinopsis de Dune en una sola llamada', async () => {
    const { edicionId, sufijo } = await crearDune();
    const { cliente, llamadas } = crearCliente();

    await expect(indiceSemantico.indexarEdicion(edicionId, cliente)).resolves.toEqual({
      creados: 4,
      actualizados: 0,
      omitidos: 0,
      eliminados: 0
    });

    const fragmentos = await fragmentosDe(edicionId);
    expect(fragmentos.map(({ tipo }) => tipo).sort()).toEqual(['editorial', 'identidad', 'sinopsis', 'temas']);
    expect(llamadas).toHaveLength(1);
    expect(llamadas[0]).toHaveLength(4);
    expect(fragmentos.find(({ tipo }) => tipo === 'identidad')?.texto).toContain(
      `Autores: Frank Herbert ${sufijo}, Brian Herbert ${sufijo}.`
    );
    expect(fragmentos.find(({ tipo }) => tipo === 'identidad')?.texto).toContain('Serie: Dune, volumen 1.');
    expect(fragmentos.find(({ tipo }) => tipo === 'temas')?.texto).toContain('Science Fiction');
    expect(fragmentos.find(({ tipo }) => tipo === 'editorial')?.texto).toContain('ISBN-13: isbn-');
  });

  it('repetir una edición sin cambios omite todos los fragmentos sin llamar a embed', async () => {
    const { edicionId } = await crearDune();
    const { cliente, llamadas } = crearCliente();
    await indiceSemantico.indexarEdicion(edicionId, cliente);
    llamadas.length = 0;

    await expect(indiceSemantico.indexarEdicion(edicionId, cliente)).resolves.toEqual({
      creados: 0,
      actualizados: 0,
      omitidos: 4,
      eliminados: 0
    });
    expect(llamadas).toHaveLength(0);
  });

  it('cambiar sólo la sinopsis regenera únicamente su fragmento', async () => {
    const { edicionId } = await crearDune();
    const { cliente, llamadas } = crearCliente();
    await indiceSemantico.indexarEdicion(edicionId, cliente);
    llamadas.length = 0;
    await db.update(edicion).set({ sinopsis: 'Arrakis concentra especia, ecología y poder.' })
      .where(eq(edicion.id, edicionId));

    await expect(indiceSemantico.indexarEdicion(edicionId, cliente)).resolves.toEqual({
      creados: 0,
      actualizados: 1,
      omitidos: 3,
      eliminados: 0
    });
    expect(llamadas).toHaveLength(1);
    expect(llamadas[0]).toHaveLength(1);
    expect(llamadas[0][0]).toContain('Arrakis concentra especia, ecología y poder.');
  });

  it('acortar la sinopsis elimina los fragmentos sobrantes', async () => {
    const sinopsisLarga = Array.from({ length: 500 }, (_, indice) => `palabra${indice + 1}`).join(' ');
    const { edicionId } = await crearDune(sinopsisLarga);
    const { cliente } = crearCliente();
    await indiceSemantico.indexarEdicion(edicionId, cliente);
    expect((await fragmentosDe(edicionId)).filter(({ tipo }) => tipo === 'sinopsis')).toHaveLength(2);
    await db.update(edicion).set({ sinopsis: 'Una sinopsis breve.' }).where(eq(edicion.id, edicionId));

    await expect(indiceSemantico.indexarEdicion(edicionId, cliente)).resolves.toEqual({
      creados: 0,
      actualizados: 1,
      omitidos: 3,
      eliminados: 1
    });
    expect((await fragmentosDe(edicionId)).filter(({ tipo }) => tipo === 'sinopsis')).toHaveLength(1);
  });

  it('un espacio nuevo regenera todos sus fragmentos sin tocar el anterior', async () => {
    const { edicionId } = await crearDune();
    const inicial = crearCliente();
    await indiceSemantico.indexarEdicion(edicionId, inicial.cliente);
    const otroEspacio = `${ESPACIO}:revision=2`;
    const nuevo = crearCliente(otroEspacio);

    await expect(indiceSemantico.indexarEdicion(edicionId, nuevo.cliente)).resolves.toEqual({
      creados: 4,
      actualizados: 0,
      omitidos: 0,
      eliminados: 0
    });
    expect(nuevo.llamadas).toHaveLength(1);
    expect(nuevo.llamadas[0]).toHaveLength(4);
    expect(await fragmentosDe(edicionId, ESPACIO)).toHaveLength(4);
    expect(await fragmentosDe(edicionId, otroEspacio)).toHaveLength(4);
  });

  it('rechaza planes de otro espacio antes de generar embeddings o escribir', async () => {
    const { edicionId } = await crearDune();
    const plan = await indiceSemantico.prepararIndexacionEdicion(edicionId, ESPACIO);
    if (!plan) throw new Error('La edición debería producir un plan.');
    const incompatible = crearCliente(`${ESPACIO}:incompatible`);

    await expect(indiceSemantico.ejecutarPlanesIndexacion([plan], incompatible.cliente))
      .rejects.toThrow('El espacio de todos los planes debe coincidir con el del cliente.');
    expect(incompatible.llamadas).toHaveLength(0);
    expect(await fragmentosDe(edicionId)).toHaveLength(0);
  });

  it('reasocia los vectores de varios planes aunque un lote cruce ediciones', async () => {
    const primera = await crearDune();
    const segunda = await crearDune();
    const planes = await Promise.all([
      indiceSemantico.prepararIndexacionEdicion(primera.edicionId, ESPACIO),
      indiceSemantico.prepararIndexacionEdicion(segunda.edicionId, ESPACIO)
    ]);
    if (!planes[0] || !planes[1]) throw new Error('Ambas ediciones deberían producir planes.');
    const tamanos: number[] = [];
    const cliente: ClienteEmbeddings = {
      modelo: 'openai/text-embedding-3-small',
      espacio: ESPACIO,
      dimensiones: 1024,
      async embed(textos) {
        tamanos.push(textos.length);
        return textos.map((texto) => Array(1024).fill(texto.includes(primera.sufijo) ? 0.11 : 0.22));
      }
    };

    await expect(indiceSemantico.ejecutarPlanesIndexacion(
      [planes[0], planes[1]], cliente, 3
    )).resolves.toEqual({ creados: 8, actualizados: 0, omitidos: 0, eliminados: 0 });

    expect(tamanos).toEqual([3, 3, 2]);
    expect((await fragmentosDe(primera.edicionId)).map(({ embedding }) => embedding[0]))
      .toEqual([0.11, 0.11, 0.11, 0.11]);
    expect((await fragmentosDe(segunda.edicionId)).map(({ embedding }) => embedding[0]))
      .toEqual([0.22, 0.22, 0.22, 0.22]);
  });

  it('prefiere la autoría de la edición y conserva el autor canónico como fallback', async () => {
    const corregidaId = await crearEdicionConAutoria({
      autorCanonico: 'Autor viejo',
      autoresTexto: ' Autora corregida, Autora corregida '
    });
    const canonicaId = await crearEdicionConAutoria({
      autorCanonico: 'Autor canónico',
      autoresTexto: null
    });
    const { cliente } = crearCliente();

    await indiceSemantico.indexarEdicion(corregidaId, cliente);
    await indiceSemantico.indexarEdicion(canonicaId, cliente);

    const identidadCorregida = (await fragmentosDe(corregidaId))
      .find(({ tipo }) => tipo === 'identidad')?.texto;
    const identidadCanonica = (await fragmentosDe(canonicaId))
      .find(({ tipo }) => tipo === 'identidad')?.texto;
    expect(identidadCorregida).toContain('Autor: Autora corregida.');
    expect(identidadCorregida).not.toContain('Autor viejo');
    expect(identidadCanonica).toContain('Autor: Autor canónico.');
  });

  it('no expone ningún camino para indexar notas', () => {
    expect(indiceSemantico).not.toHaveProperty('indexarNota');
  });
});
