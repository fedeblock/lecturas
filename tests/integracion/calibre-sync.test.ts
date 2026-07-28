import { describe, it, expect, beforeEach } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '../../src/lib/server/db';
import { hogar, usuario, edicion, ejemplar, revisionDuplicado } from '../../src/lib/server/db/schema';
import { leerLibrosCalibre } from '../../src/lib/server/calibre/leer-metadata';
import { sincronizarCalibre } from '../../src/lib/server/calibre/sync';
import { crearLibreriaFixture } from '../ayudas/calibre-fixture';
import { limpiarTablas } from '../ayudas/db';

async function propietario() {
  const [casa] = await db.insert(hogar).values({ nombre: 'Casa' }).returning();
  const [u] = await db.insert(usuario).values({
    nombre: 'Fede', email: 'f@e.com', hashPassword: 'x', rol: 'admin', hogarId: casa.id
  }).returning();
  return u.id;
}

describe('lectura de metadata.db', () => {
  it('extrae título, autor, idioma, ISBN, sinopsis y formatos', () => {
    const dir = crearLibreriaFixture([{
      id: 1, title: 'Dune', author: 'Herbert, Frank', lang: 'spa',
      isbn: '9788497596428', comments: 'Arrakis.', formats: ['EPUB', 'MOBI'],
      publisher: 'Debolsillo'
    }]);
    const libros = leerLibrosCalibre(dir);
    expect(libros).toHaveLength(1);
    expect(libros[0]).toMatchObject({
      calibreBookId: 1, titulo: 'Dune', autores: ['Herbert, Frank'],
      idioma: 'spa', isbn: '9788497596428', editorial: 'Debolsillo', fuente: 'calibre'
    });
    expect(libros[0].formatos.sort()).toEqual(['EPUB', 'MOBI']);
  });

  it('devuelve la sinopsis ya en texto plano', () => {
    const dir = crearLibreriaFixture([{
      id: 1, title: 'Divergente', author: 'Roth, Veronica',
      comments: '<p>El libro <i>Divergente</i> de Roth.</p><p>Tom &amp; Jerry.</p>'
    }]);
    expect(leerLibrosCalibre(dir)[0].sinopsis)
      .toBe('El libro Divergente de Roth.\nTom & Jerry.');
  });

  it('separa varios autores sin partir por la coma de "Apellido, Nombre"', () => {
    const dir = crearLibreriaFixture([{
      id: 1, title: 'Good Omens', author: 'Gaiman, Neil',
      authors: ['Gaiman, Neil', 'Pratchett, Terry']
    }]);
    const libros = leerLibrosCalibre(dir);
    expect(libros[0].autores).toEqual(['Gaiman, Neil', 'Pratchett, Terry']);
  });
});

describe('sincronizarCalibre', () => {
  beforeEach(limpiarTablas);

  it('da de alta cada libro con su ejemplar digital', async () => {
    const dir = crearLibreriaFixture([
      { id: 1, title: 'Dune', author: 'Frank Herbert', isbn: '9788497596428' },
      { id: 2, title: 'Rayuela', author: 'Julio Cortázar' }
    ]);
    const resumen = await sincronizarCalibre({ rutaLibreria: dir, propietarioId: await propietario() });

    expect(resumen).toMatchObject({ leidos: 2, nuevos: 2, enRevision: 0 });
    expect(await db.select().from(edicion)).toHaveLength(2);

    const ejemplares = await db.select().from(ejemplar);
    expect(ejemplares).toHaveLength(2);
    expect(ejemplares.every((e) => e.tipo === 'digital')).toBe(true);
    expect(ejemplares.map((e) => e.calibreBookId).sort()).toEqual([1, 2]);
  });

  it('es idempotente: correrlo dos veces no duplica nada', async () => {
    const dir = crearLibreriaFixture([{ id: 1, title: 'Dune', author: 'Frank Herbert' }]);
    const p = await propietario();
    await sincronizarCalibre({ rutaLibreria: dir, propietarioId: p });
    const segundo = await sincronizarCalibre({ rutaLibreria: dir, propietarioId: p });

    expect(segundo.nuevos).toBe(0);
    expect(segundo.existentes).toBe(1);
    expect(await db.select().from(ejemplar)).toHaveLength(1);
  });

  it('guarda la sinopsis en texto plano, sin etiquetas HTML', async () => {
    const dir = crearLibreriaFixture([{
      id: 1, title: 'Divergente', author: 'Veronica Roth',
      comments: '<p>Una sola opci&#243;n puede <i>transformarte</i>.</p><p>O destruirte.</p>'
    }]);
    await sincronizarCalibre({ rutaLibreria: dir, propietarioId: await propietario() });

    const [e] = await db.select().from(edicion);
    expect(e.sinopsis).toBe('Una sola opción puede transformarte.\nO destruirte.');
    expect(e.sinopsis).not.toContain('<');
  });

  it('encola los tomos que comparten ISBN en vez de fundirlos', async () => {
    const dir = crearLibreriaFixture([
      { id: 1, title: 'La comédie humaine Livre 1, Tome 1', author: 'Honoré de Balzac', lang: 'fra', isbn: '1412175275' },
      { id: 2, title: 'La comédie humaine Livre 4', author: 'Honoré de Balzac', lang: 'fra', isbn: '1412175275' }
    ]);
    const resumen = await sincronizarCalibre({ rutaLibreria: dir, propietarioId: await propietario() });

    expect(resumen.enRevision).toBe(1);
    expect(await db.select().from(edicion)).toHaveLength(1);
    const pendientes = await db.select().from(revisionDuplicado);
    expect(pendientes).toHaveLength(1);
    expect(pendientes[0].motivo).toContain('ISBN');
  });

  it('conserva el ejemplar de un libro que desapareció de Calibre', async () => {
    const p = await propietario();
    const conDos = crearLibreriaFixture([
      { id: 1, title: 'Dune', author: 'Frank Herbert' },
      { id: 2, title: 'Rayuela', author: 'Julio Cortázar' }
    ]);
    await sincronizarCalibre({ rutaLibreria: conDos, propietarioId: p });

    const conUno = crearLibreriaFixture([{ id: 1, title: 'Dune', author: 'Frank Herbert' }]);
    const resumen = await sincronizarCalibre({ rutaLibreria: conUno, propietarioId: p });

    // El libro que desapareció no cuenta como nuevo ni como existente: la
    // segunda sync ni siquiera lo mira, porque ya no aparece en la lectura
    // de Calibre. Los ebooks de esta biblioteca son DRM-free y no se
    // pierden, así que no hay nada que marcar.
    expect(resumen).toMatchObject({ leidos: 1, nuevos: 0, existentes: 1, enRevision: 0 });

    const [huerfano] = await db.select().from(ejemplar).where(eq(ejemplar.calibreBookId, 2));
    // No se borra ni se marca: sigue "disponible", con sus lecturas y
    // notas intactas. Solo su descarga dejaría de resolver.
    expect(huerfano).toBeDefined();
    expect(huerfano.estado).toBe('disponible');

    const ejemplares = await db.select().from(ejemplar);
    expect(ejemplares).toHaveLength(2);
  });

  it('se niega a sincronizar una biblioteca vacía', async () => {
    const p = await propietario();
    const conDos = crearLibreriaFixture([
      { id: 1, title: 'Dune', author: 'Frank Herbert' },
      { id: 2, title: 'Rayuela', author: 'Julio Cortázar' }
    ]);
    await sincronizarCalibre({ rutaLibreria: conDos, propietarioId: p });

    const vacia = crearLibreriaFixture([]);
    await expect(sincronizarCalibre({ rutaLibreria: vacia, propietarioId: p })).rejects.toThrow();

    // Lo importante no es solo que rechace: es que no tocó el catálogo.
    const ejemplares = await db.select().from(ejemplar);
    expect(ejemplares).toHaveLength(2);
    expect(ejemplares.every((e) => e.estado === 'disponible')).toBe(true);
  });
});
