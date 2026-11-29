import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { sincronizarCalibre } from '../../src/lib/server/calibre/sync';
import type { LibroCalibre } from '../../src/lib/server/calibre/leer-metadata';
import { prepararIndexacionEdicion } from '../../src/lib/server/busqueda/indice-semantico';
import { altaLibro } from '../../src/lib/server/catalogo/alta';
import { db } from '../../src/lib/server/db';
import {
  calibreEspejo,
  edicion,
  edicionTag,
  ejemplar,
  localizacion,
  tag,
  trabajoIndexacionSemantica,
  usuario
} from '../../src/lib/server/db/schema';
import { crearLibreriaFixture } from '../ayudas/calibre-fixture';
import { vincularTag } from '../../src/lib/server/catalogo/tags';
import { limpiarTablas } from '../ayudas/db';

function calibreBookIdAislado(): number {
  return 1_000_000 + Number.parseInt(randomUUID().replaceAll('-', '').slice(0, 7), 16);
}

function isbnAislado(): string {
  const nueve = (Number.parseInt(randomUUID().replaceAll('-', '').slice(0, 8), 16) % 1_000_000_000)
    .toString().padStart(9, '0');
  const doce = `978${nueve}`;
  const suma = [...doce].reduce((total, digito, indice) =>
    total + Number(digito) * (indice % 2 === 0 ? 1 : 3), 0);
  return `${doce}${(10 - (suma % 10)) % 10}`;
}

const ESPACIO = 'openai/text-embedding-3-small:dimensions=1024:chunks=v1';

async function borrarTrabajo(edicionId: number) {
  await db.delete(trabajoIndexacionSemantica)
    .where(eq(trabajoIndexacionSemantica.edicionId, edicionId));
}

async function plan(edicionId: number) {
  const preparado = await prepararIndexacionEdicion(edicionId, ESPACIO);
  if (!preparado) throw new Error(`No se pudo preparar la edición ${edicionId}.`);
  return preparado;
}

async function propietarioAislado(sufijo: string): Promise<number> {
  const [casa] = await db.insert(localizacion).values({
    nombre: `Casa indexación Calibre ${sufijo}`
  }).returning({ id: localizacion.id });
  const [propietario] = await db.insert(usuario).values({
    nombre: `Propietario Calibre ${sufijo}`,
    email: `calibre-indexacion-${sufijo}@example.test`,
    hashPassword: 'fixture-no-reset',
    rol: 'admin',
    localizacionId: casa.id
  }).returning({ id: usuario.id });
  return propietario.id;
}

async function edicionDelLibro(calibreBookId: number): Promise<number> {
  const [fila] = await db.select({ edicionId: ejemplar.edicionId }).from(ejemplar)
    .where(eq(ejemplar.calibreBookId, calibreBookId));
  if (!fila) throw new Error(`No existe el ejemplar Calibre ${calibreBookId}.`);
  return fila.edicionId;
}

async function nombresDeTags(edicionId: number): Promise<string[]> {
  const filas = await db.select({ nombre: tag.nombre }).from(edicionTag)
    .innerJoin(tag, eq(tag.id, edicionTag.tagId))
    .where(eq(edicionTag.edicionId, edicionId));
  return filas.map(({ nombre }) => nombre).sort();
}

async function trabajos(edicionId: number) {
  return db.select().from(trabajoIndexacionSemantica)
    .where(eq(trabajoIndexacionSemantica.edicionId, edicionId));
}

describe('indexación incremental tras sincronizar Calibre', () => {
  /*
    Cada prueba sincroniza una biblioteca de UN libro. Si otro fichero dejó
    ebooks en la base, el sync lo lee como una biblioteca encogida y no toca los
    tags: fallaban siete pruebas según el orden en que corrieran los ficheros.

    Con `SIN_REINICIAR` (`npm run test:semantica`) no se vacía nada: ese modo
    trabaja contra datos que alguien cargó a propósito.
  */
  beforeEach(async () => {
    if (!process.env.SIN_REINICIAR) await limpiarTablas();
  });

  it('encola libros nuevos y cambiados, pero no vuelve a encolar los omitidos por huella', async () => {
    const sufijo = randomUUID();
    const calibreBookId = calibreBookIdAislado();
    const propietarioId = await propietarioAislado(sufijo);
    const titulo = `Calibre incremental ${sufijo}`;
    const sinCambios = crearLibreriaFixture([{
      id: calibreBookId,
      title: titulo,
      author: `Autora ${sufijo}`,
      comments: 'Sinopsis inicial.'
    }]);

    const primera = await sincronizarCalibre({ rutaLibreria: sinCambios, propietarioId });
    expect(primera.nuevos).toBe(1);
    const edicionId = await edicionDelLibro(calibreBookId);
    expect(await trabajos(edicionId)).toHaveLength(1);

    // Simula que el worker terminó exclusivamente el trabajo de este fixture.
    await borrarTrabajo(edicionId);

    const segunda = await sincronizarCalibre({ rutaLibreria: sinCambios, propietarioId });
    expect(segunda.omitidos).toBe(1);
    expect(await trabajos(edicionId)).toHaveLength(0);

    const conCambio = crearLibreriaFixture([{
      id: calibreBookId,
      title: titulo,
      author: `Autora ${sufijo}`,
      comments: 'Sinopsis corregida en Calibre.'
    }]);
    const tercera = await sincronizarCalibre({ rutaLibreria: conCambio, propietarioId });
    expect(tercera.actualizados).toBe(1);
    expect(await trabajos(edicionId)).toHaveLength(1);
  });

  it('revierte el espejo si falla el enqueue y lo recupera en la siguiente sincronización', async () => {
    const sufijo = randomUUID();
    const calibreBookId = calibreBookIdAislado();
    const propietarioId = await propietarioAislado(sufijo);
    const rutaLibreria = crearLibreriaFixture([{
      id: calibreBookId,
      title: `Calibre rollback ${sufijo}`,
      author: `Autor ${sufijo}`
    }]);

    await expect(sincronizarCalibre({
      rutaLibreria,
      propietarioId,
      encolar: async () => {
        throw new Error('enqueue local fallido');
      }
    })).rejects.toThrow('enqueue local fallido');

    expect(await db.select().from(calibreEspejo)
      .where(eq(calibreEspejo.calibreBookId, calibreBookId))).toHaveLength(0);
    const edicionId = await edicionDelLibro(calibreBookId);
    expect(await trabajos(edicionId)).toHaveLength(0);

    const recuperada = await sincronizarCalibre({ rutaLibreria, propietarioId });
    expect(recuperada).toMatchObject({ existentes: 1, omitidos: 0 });
    expect(await trabajos(edicionId)).toHaveLength(1);
  });

  it('recupera un cambio H2 cuyo enqueue falló dejando la huella H1', async () => {
    const sufijo = randomUUID();
    const calibreBookId = calibreBookIdAislado();
    const propietarioId = await propietarioAislado(sufijo);
    const titulo = `Calibre actualización rollback ${sufijo}`;
    const h1 = crearLibreriaFixture([{
      id: calibreBookId,
      title: titulo,
      author: `Autora ${sufijo}`,
      comments: 'Sinopsis H1.'
    }]);
    await sincronizarCalibre({ rutaLibreria: h1, propietarioId });
    const edicionId = await edicionDelLibro(calibreBookId);
    await borrarTrabajo(edicionId);

    const h2 = crearLibreriaFixture([{
      id: calibreBookId,
      title: titulo,
      author: `Autora ${sufijo}`,
      comments: 'Sinopsis H2.'
    }]);
    await expect(sincronizarCalibre({
      rutaLibreria: h2,
      propietarioId,
      encolar: async () => {
        throw new Error('enqueue H2 fallido');
      }
    })).rejects.toThrow('enqueue H2 fallido');
    expect(await trabajos(edicionId)).toHaveLength(0);

    const recuperada = await sincronizarCalibre({ rutaLibreria: h2, propietarioId });
    expect(recuperada).toMatchObject({ existentes: 1, omitidos: 0 });
    expect(await trabajos(edicionId)).toHaveLength(1);
  });

  it('normaliza y propaga un ISBN corregido hasta el plan semántico', async () => {
    const sufijo = randomUUID();
    const calibreBookId = calibreBookIdAislado();
    const propietarioId = await propietarioAislado(sufijo);
    const titulo = `Calibre ISBN ${sufijo}`;
    const isbnInicial = isbnAislado();
    const isbnNuevo = isbnAislado();
    const inicial = crearLibreriaFixture([{
      id: calibreBookId, title: titulo, author: `Autora ${sufijo}`, isbn: isbnInicial
    }]);
    await sincronizarCalibre({ rutaLibreria: inicial, propietarioId });
    const edicionId = await edicionDelLibro(calibreBookId);
    await borrarTrabajo(edicionId);

    const conCambio = crearLibreriaFixture([{
      id: calibreBookId,
      title: titulo,
      author: `Autora ${sufijo}`,
      isbn: `${isbnNuevo.slice(0, 3)}-${isbnNuevo.slice(3, 4)}-${isbnNuevo.slice(4)}`
    }]);
    const resumen = await sincronizarCalibre({ rutaLibreria: conCambio, propietarioId });

    expect(resumen.actualizados).toBe(1);
    expect((await db.select({ isbn13: edicion.isbn13 }).from(edicion)
      .where(eq(edicion.id, edicionId)))[0]?.isbn13).toBe(isbnNuevo);
    expect((await plan(edicionId)).pendientes.find(({ tipo }) => tipo === 'editorial')?.texto)
      .toContain(`ISBN-13: ${isbnNuevo}.`);
  });

  it('propaga un número de páginas corregido y conserva el valor si luego falta', async () => {
    const sufijo = randomUUID();
    const calibreBookId = calibreBookIdAislado();
    const propietarioId = await propietarioAislado(sufijo);
    const rutaLibreria = crearLibreriaFixture([{
      id: calibreBookId, title: `Calibre páginas ${sufijo}`, author: `Autor ${sufijo}`
    }]);
    const base: LibroCalibre = {
      calibreBookId,
      titulo: `Calibre páginas ${sufijo}`,
      autores: [`Autor ${sufijo}`],
      idioma: 'spa',
      formatos: [{ formato: 'EPUB', bytes: 1024 }],
      fuente: 'calibre'
    };
    await sincronizarCalibre({
      rutaLibreria, propietarioId, leerLibros: () => [{ ...base, paginas: 180 }]
    });
    const edicionId = await edicionDelLibro(calibreBookId);
    await borrarTrabajo(edicionId);

    const resumen = await sincronizarCalibre({
      rutaLibreria, propietarioId, leerLibros: () => [{ ...base, paginas: 240 }]
    });
    expect(resumen.actualizados).toBe(1);
    expect((await db.select({ paginas: edicion.paginas }).from(edicion)
      .where(eq(edicion.id, edicionId)))[0]?.paginas).toBe(240);
    expect((await plan(edicionId)).pendientes.find(({ tipo }) => tipo === 'editorial')?.texto)
      .toContain('Páginas: 240.');

    await borrarTrabajo(edicionId);
    await sincronizarCalibre({
      rutaLibreria, propietarioId, leerLibros: () => [{ ...base, paginas: undefined }]
    });
    expect((await db.select({ paginas: edicion.paginas }).from(edicion)
      .where(eq(edicion.id, edicionId)))[0]?.paginas).toBe(240);
  });

  it('añade el tag nuevo normalizado, lo cuenta y lo prepara para indexar', async () => {
    const sufijo = randomUUID();
    const calibreBookId = calibreBookIdAislado();
    const propietarioId = await propietarioAislado(sufijo);
    const titulo = `Calibre tags ${sufijo}`;
    const tagInicial = `Tema inicial ${sufijo}`;
    const tagNuevo = `Tema nuevo ${sufijo}`;
    const inicial = crearLibreriaFixture([{
      id: calibreBookId, title: titulo, author: `Autora ${sufijo}`, tags: [tagInicial]
    }]);
    await sincronizarCalibre({ rutaLibreria: inicial, propietarioId });
    const edicionId = await edicionDelLibro(calibreBookId);
    await borrarTrabajo(edicionId);

    const conCambio = crearLibreriaFixture([{
      id: calibreBookId,
      title: titulo,
      author: `Autora ${sufijo}`,
      tags: [tagInicial, `  ${tagNuevo}  `, tagNuevo]
    }]);
    const resumen = await sincronizarCalibre({ rutaLibreria: conCambio, propietarioId });

    // Los tags no alimentan `actualizados`: se reconcilian por edición, en una
    // pasada aparte, y por eso tienen sus propios contadores.
    expect(resumen.tagsAgregados).toBe(1);
    expect(resumen.tagsBorrados).toBe(0);
    expect(await nombresDeTags(edicionId)).toEqual([tagInicial, tagNuevo].sort());
    expect((await plan(edicionId)).pendientes.find(({ tipo }) => tipo === 'temas')?.texto)
      .toContain(tagNuevo);
  });

  it('borra de la edición el tag que se quitó en Calibre', async () => {
    const sufijo = randomUUID();
    const calibreBookId = calibreBookIdAislado();
    const propietarioId = await propietarioAislado(sufijo);
    const titulo = `Calibre tag quitado ${sufijo}`;
    const queda = `Tema que queda ${sufijo}`;
    const seVa = `Tema que se va ${sufijo}`;
    const conAmbos = crearLibreriaFixture([{
      id: calibreBookId, title: titulo, author: `Autora ${sufijo}`, tags: [queda, seVa]
    }]);
    await sincronizarCalibre({ rutaLibreria: conAmbos, propietarioId });
    const edicionId = await edicionDelLibro(calibreBookId);

    const sinUno = crearLibreriaFixture([{
      id: calibreBookId, title: titulo, author: `Autora ${sufijo}`, tags: [queda]
    }]);
    const resumen = await sincronizarCalibre({ rutaLibreria: sinUno, propietarioId });

    expect(resumen.tagsBorrados).toBe(1);
    expect(await nombresDeTags(edicionId)).toEqual([queda]);
  });

  it('reencola para indexar la edición que perdió un tag', async () => {
    // `indice-semantico.ts` lee los tags de la base, no de Calibre: sin
    // reencolar, el tag borrado seguiría saliendo en las búsquedas semánticas.
    const sufijo = randomUUID();
    const calibreBookId = calibreBookIdAislado();
    const propietarioId = await propietarioAislado(sufijo);
    const titulo = `Calibre reencolado ${sufijo}`;
    const queda = `Tema queda ${sufijo}`;
    const seVa = `Tema se va ${sufijo}`;
    const conDos = crearLibreriaFixture([{
      id: calibreBookId, title: titulo, author: `Autora ${sufijo}`, tags: [queda, seVa]
    }]);
    await sincronizarCalibre({ rutaLibreria: conDos, propietarioId });
    const edicionId = await edicionDelLibro(calibreBookId);
    await borrarTrabajo(edicionId);

    const conUno = crearLibreriaFixture([{
      id: calibreBookId, title: titulo, author: `Autora ${sufijo}`, tags: [queda]
    }]);
    await sincronizarCalibre({ rutaLibreria: conUno, propietarioId });

    expect(await trabajos(edicionId)).toHaveLength(1);
    expect((await plan(edicionId)).pendientes.find(({ tipo }) => tipo === 'temas')?.texto)
      .not.toContain(seVa);
  });

  it('si falla el enqueue, el tag borrado vuelve y lo recupera la corrida siguiente', async () => {
    /*
      La reconciliación comparte transacción con el encolado, y este test es lo
      único que lo sostiene. Sacarla de ahí no rompe ningún otro test: el tag
      quedaría borrado sin reindexar, el índice semántico seguiría devolviéndolo
      y la corrida siguiente saltearía el libro por huella, así que nada volvería
      a disparar el arreglo.
    */
    const sufijo = randomUUID();
    const calibreBookId = calibreBookIdAislado();
    const propietarioId = await propietarioAislado(sufijo);
    const titulo = `Calibre tag rollback ${sufijo}`;
    const queda = `Tema queda ${sufijo}`;
    const seVa = `Tema se va ${sufijo}`;
    const conDos = crearLibreriaFixture([{
      id: calibreBookId, title: titulo, author: `Autora ${sufijo}`, tags: [queda, seVa]
    }]);
    await sincronizarCalibre({ rutaLibreria: conDos, propietarioId });
    const edicionId = await edicionDelLibro(calibreBookId);
    await borrarTrabajo(edicionId);

    const conUno = crearLibreriaFixture([{
      id: calibreBookId, title: titulo, author: `Autora ${sufijo}`, tags: [queda]
    }]);
    await expect(sincronizarCalibre({
      rutaLibreria: conUno,
      propietarioId,
      encolar: async () => {
        throw new Error('enqueue de tags fallido');
      }
    })).rejects.toThrow('enqueue de tags fallido');

    // El tag SIGUE: si se hubiera ido sin encolar, nadie lo repondría.
    expect(await nombresDeTags(edicionId)).toEqual([queda, seVa].sort());
    expect(await trabajos(edicionId)).toHaveLength(0);

    const recuperada = await sincronizarCalibre({ rutaLibreria: conUno, propietarioId });
    expect(recuperada.tagsBorrados).toBe(1);
    expect(await nombresDeTags(edicionId)).toEqual([queda]);
    expect(await trabajos(edicionId)).toHaveLength(1);
  });

  it('no toca el tag que puso el enriquecimiento y Calibre nunca trajo', async () => {
    const sufijo = randomUUID();
    const calibreBookId = calibreBookIdAislado();
    const propietarioId = await propietarioAislado(sufijo);
    const titulo = `Calibre ajeno ${sufijo}`;
    const deCalibre = `Tema Calibre ${sufijo}`;
    const enriquecido = `Tema enriquecido ${sufijo}`;
    const libreria = crearLibreriaFixture([{
      id: calibreBookId, title: titulo, author: `Autora ${sufijo}`, tags: [deCalibre]
    }]);
    await sincronizarCalibre({ rutaLibreria: libreria, propietarioId });
    const edicionId = await edicionDelLibro(calibreBookId);
    await vincularTag(edicionId, enriquecido, 'enriquecimiento');

    const resumen = await sincronizarCalibre({ rutaLibreria: libreria, propietarioId });

    expect(resumen.tagsBorrados).toBe(0);
    expect(await nombresDeTags(edicionId)).toEqual([deCalibre, enriquecido].sort());
  });

  it('conserva el tag de doble origen y le baja solo la marca de Calibre', async () => {
    const sufijo = randomUUID();
    const calibreBookId = calibreBookIdAislado();
    const propietarioId = await propietarioAislado(sufijo);
    const titulo = `Calibre doble origen ${sufijo}`;
    const compartido = `Tema compartido ${sufijo}`;
    const conTag = crearLibreriaFixture([{
      id: calibreBookId, title: titulo, author: `Autora ${sufijo}`, tags: [compartido]
    }]);
    await sincronizarCalibre({ rutaLibreria: conTag, propietarioId });
    const edicionId = await edicionDelLibro(calibreBookId);
    await vincularTag(edicionId, compartido, 'enriquecimiento');

    const sinTag = crearLibreriaFixture([{
      id: calibreBookId, title: titulo, author: `Autora ${sufijo}`
    }]);
    const resumen = await sincronizarCalibre({ rutaLibreria: sinTag, propietarioId });

    expect(resumen.tagsBorrados).toBe(0);
    expect(await nombresDeTags(edicionId)).toEqual([compartido]);
    const [fila] = await db.select({
      deCalibre: edicionTag.deCalibre, deEnriquecimiento: edicionTag.deEnriquecimiento
    }).from(edicionTag).where(eq(edicionTag.edicionId, edicionId));
    expect(fila).toEqual({ deCalibre: false, deEnriquecimiento: true });
  });

  it('borra todos los tags de Calibre cuando el libro se queda sin ninguno', async () => {
    const sufijo = randomUUID();
    const calibreBookId = calibreBookIdAislado();
    const propietarioId = await propietarioAislado(sufijo);
    const titulo = `Calibre sin tags ${sufijo}`;
    const conDos = crearLibreriaFixture([{
      id: calibreBookId,
      title: titulo,
      author: `Autora ${sufijo}`,
      tags: [`Uno ${sufijo}`, `Dos ${sufijo}`]
    }]);
    await sincronizarCalibre({ rutaLibreria: conDos, propietarioId });
    const edicionId = await edicionDelLibro(calibreBookId);

    const vacio = crearLibreriaFixture([{
      id: calibreBookId, title: titulo, author: `Autora ${sufijo}`
    }]);
    const resumen = await sincronizarCalibre({ rutaLibreria: vacio, propietarioId });

    expect(resumen.tagsBorrados).toBe(2);
    expect(await nombresDeTags(edicionId)).toEqual([]);
  });

  it('aplica ISBN, páginas y tags al enlazar el primer ejemplar con una edición existente', async () => {
    const sufijo = randomUUID();
    const calibreBookId = calibreBookIdAislado();
    const propietarioId = await propietarioAislado(sufijo);
    const titulo = `Calibre enlazado ${sufijo}`;
    const autor = `Autora enlazada ${sufijo}`;
    const isbn = isbnAislado();
    const tagAnterior = `Tema anterior ${sufijo}`;
    const tagCalibre = `Tema Calibre ${sufijo}`;
    const alta = await altaLibro({
      titulo,
      autores: [autor],
      idioma: 'spa',
      tags: [tagAnterior],
      fuente: 'manual'
    }, { tipo: 'nuevo' });
    if (!alta) throw new Error('El alta canónica aislada no debía ir a revisión.');
    const rutaLibreria = crearLibreriaFixture([{
      id: calibreBookId, title: titulo, author: autor
    }]);
    const libro: LibroCalibre = {
      calibreBookId,
      titulo,
      autores: [autor],
      idioma: 'spa',
      isbn,
      paginas: 321,
      tags: [`  ${tagCalibre}  `],
      formatos: [{ formato: 'EPUB', bytes: 1024 }],
      fuente: 'calibre'
    };

    const resumen = await sincronizarCalibre({
      rutaLibreria,
      propietarioId,
      leerLibros: () => [libro]
    });

    expect(resumen.nuevos).toBe(1);
    expect(await edicionDelLibro(calibreBookId)).toBe(alta.edicionId);
    expect((await db.select({ isbn13: edicion.isbn13, paginas: edicion.paginas }).from(edicion)
      .where(eq(edicion.id, alta.edicionId)))[0]).toEqual({ isbn13: isbn, paginas: 321 });
    const nombres = await db.select({ nombre: tag.nombre }).from(edicionTag)
      .innerJoin(tag, eq(tag.id, edicionTag.tagId))
      .where(eq(edicionTag.edicionId, alta.edicionId));
    expect(nombres.map(({ nombre }) => nombre).sort()).toEqual([tagAnterior, tagCalibre].sort());
    const preparado = await plan(alta.edicionId);
    expect(preparado.pendientes.find(({ tipo }) => tipo === 'editorial')?.texto)
      .toContain(`ISBN-13: ${isbn}.`);
    expect(preparado.pendientes.find(({ tipo }) => tipo === 'editorial')?.texto)
      .toContain('Páginas: 321.');
    expect(preparado.pendientes.find(({ tipo }) => tipo === 'temas')?.texto)
      .toContain(tagCalibre);
  });
});
