import { beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '../../src/lib/server/db';
import { edicion } from '../../src/lib/server/db/schema';
import { altaLibro, resolver, type LibroEntrante } from '../../src/lib/server/catalogo/resolver';
import { leerLibrosCalibre } from '../../src/lib/server/calibre/leer-metadata';
import { crearLibreriaFixture } from '../ayudas/calibre-fixture';
import { limpiarTablas } from '../ayudas/db';

/** Da de alta pasando por la cascada de resolución, como el sync de verdad. */
const alta = async (libro: LibroEntrante) => altaLibro(libro, await resolver(libro));

describe('identificadores de Calibre en la edición', () => {
  beforeEach(limpiarTablas);

  it('el alta guarda asin y goodreadsId', async () => {
    const resultado = await alta({
      titulo: 'El barón rampante',
      autores: ['Italo Calvino'],
      idioma: 'spa',
      asin: 'B009UXLBB0',
      goodreadsId: '19453357',
      fuente: 'calibre'
    });

    const [e] = await db.select().from(edicion)
      .where(eq(edicion.id, resultado!.edicionId)).limit(1);
    expect(e.asin).toBe('B009UXLBB0');
    expect(e.goodreadsId).toBe('19453357');
  });

  it('el alta sin identificadores los deja en null', async () => {
    const resultado = await alta({
      titulo: 'Sin identificadores', autores: ['Nadie'], idioma: 'spa', fuente: 'calibre'
    });

    const [e] = await db.select().from(edicion)
      .where(eq(edicion.id, resultado!.edicionId)).limit(1);
    expect(e.asin).toBeNull();
    expect(e.goodreadsId).toBeNull();
  });
});

describe('leerLibrosCalibre', () => {
  it('trae el ASIN y el id de Goodreads de la tabla identifiers', () => {
    const ruta = crearLibreriaFixture([
      { id: 1, title: 'El barón rampante', author: 'Calvino, Italo', asin: 'B009UXLBB0', goodreads: '19453357' },
      { id: 2, title: 'Solo con ISBN', author: 'Nadie', isbn: '9788445074022' }
    ]);

    const libros = leerLibrosCalibre(ruta);

    const conAsin = libros.find((l) => l.calibreBookId === 1)!;
    expect(conAsin.asin).toBe('B009UXLBB0');
    expect(conAsin.goodreadsId).toBe('19453357');

    // Un libro sin esos identificadores los deja en null, no en cadena vacía:
    // `aporta` en el sync trata la cadena vacía como "no aporta", pero null es
    // lo que la columna admite y lo que el emparejamiento comprueba.
    const soloIsbn = libros.find((l) => l.calibreBookId === 2)!;
    expect(soloIsbn.asin).toBeNull();
    expect(soloIsbn.goodreadsId).toBeNull();
    expect(soloIsbn.isbn).toBe('9788445074022');
  });
});
