import { describe, it, expect, beforeEach } from 'vitest';
import { sql, eq } from 'drizzle-orm';
import { db } from '../../src/lib/server/db';
import { localizacion, usuario, edicion, ejemplar } from '../../src/lib/server/db/schema';
import { resolver, altaLibro, type LibroEntrante } from '../../src/lib/server/catalogo/resolver';
import {
  estadoEdicion, editarEdicion, aplicarPropuestaAEdicion, ponerPortadaExterna
} from '../../src/lib/server/catalogo/editar';
import { buscarTexto } from '../../src/lib/server/busqueda/texto';
import { analizarConsulta } from '../../src/lib/server/busqueda/consulta';
import { limpiarTablas } from '../ayudas/db';

async function libro(entrante: LibroEntrante, tipo: 'fisico' | 'digital', calibre?: number) {
  const [casa] = await db.select().from(localizacion).limit(1);
  const casaId = casa?.id ?? (await db.insert(localizacion).values({ nombre: 'Casa' }).returning())[0].id;
  const [u] = await db.select().from(usuario).limit(1).then(async (f) =>
    f.length ? f : db.insert(usuario).values({
      nombre: 'Fede', email: 'f@e.com', hashPassword: 'x', localizacionId: casaId
    }).returning()
  );
  const alta = await altaLibro(entrante, await resolver(entrante));
  await db.insert(ejemplar).values({
    edicionId: alta!.edicionId, propietarioId: u.id, tipo,
    ...(calibre ? { calibreBookId: calibre } : {})
  });
  return alta!;
}

const MINIMO: LibroEntrante = {
  titulo: 'ISBN 9788412345678', autores: [], idioma: 'spa', fuente: 'scan-sin-metadata'
};

describe('editar la ficha de un libro físico', () => {
  beforeEach(limpiarTablas);

  it('solo es editable si tiene un ejemplar físico', async () => {
    const fisico = await libro({ ...MINIMO }, 'fisico');
    const digital = await libro({ titulo: 'Dune', autores: ['Frank Herbert'], idioma: 'eng', fuente: 'calibre' }, 'digital', 42);

    expect(await estadoEdicion(fisico.edicionId)).toEqual({
      editable: true, respaldadaPorCalibre: false
    });
    expect(await estadoEdicion(digital.edicionId)).toEqual({
      editable: false, respaldadaPorCalibre: true
    });
  });

  it('avisa cuando la edición además la respalda Calibre', async () => {
    // Es el caso que hay que advertir: `aporta()` pisará lo editado en la
    // próxima sincronización.
    const l = await libro({ ...MINIMO }, 'fisico');
    const [u] = await db.select().from(usuario).limit(1);
    await db.insert(ejemplar).values({
      edicionId: l.edicionId, propietarioId: u.id, tipo: 'digital', calibreBookId: 99
    });
    expect(await estadoEdicion(l.edicionId)).toEqual({
      editable: true, respaldadaPorCalibre: true
    });
  });

  it('rechaza editar una edición sin ejemplar físico', async () => {
    const d = await libro({ titulo: 'Dune', autores: ['F H'], idioma: 'eng', fuente: 'calibre' }, 'digital', 7);
    await expect(editarEdicion(d.edicionId, { titulo: 'Otro', autores: [] })).rejects.toThrow(/físico/i);
  });

  it('rechaza un título vacío', async () => {
    const l = await libro({ ...MINIMO }, 'fisico');
    await expect(editarEdicion(l.edicionId, { titulo: '   ', autores: [] })).rejects.toThrow(/título/i);
  });

  it('guarda los campos y rehace el título normalizado', async () => {
    // `titulo_norm` alimenta el resolvedor de duplicados y el índice A-Z: si
    // se queda con el viejo, el libro se archiva bajo la letra equivocada.
    const l = await libro({ ...MINIMO }, 'fisico');
    await editarEdicion(l.edicionId, {
      titulo: 'El nombre del viento', autores: ['Patrick Rothfuss'],
      editorial: 'Plaza & Janés', anio: 2007, paginas: 880,
      isbn: '9788401352836', sinopsis: 'Kvothe cuenta su historia.'
    });

    const [e] = await db.select().from(edicion).where(eq(edicion.id, l.edicionId));
    expect(e).toMatchObject({
      titulo: 'El nombre del viento', editorial: 'Plaza & Janés',
      anio: 2007, paginas: 880, isbn13: '9788401352836'
    });
    // `normalizarTitulo` descarta el artículo inicial.
    expect(e.tituloNorm).toBe('nombre del viento');
  });

  it('deja el libro buscable por el autor nuevo, y no por el viejo', async () => {
    // `autores_texto` es el desnormalizado que alimenta la columna generada
    // `busqueda`: sin rehacerlo, el libro queda con los autores viejos en el
    // índice y los nuevos solo en la tabla.
    const l = await libro({
      titulo: 'Libro', autores: ['Autor Equivocado'], idioma: 'spa', fuente: 'csv'
    }, 'fisico');

    await editarEdicion(l.edicionId, { titulo: 'Libro', autores: ['Ursula K. Le Guin'] });

    expect((await buscarTexto('Guin')).map((x) => x.titulo)).toEqual(['Libro']);
    expect(await buscarTexto('Equivocado')).toEqual([]);

    // Y también por el prefijo, que consulta la tabla y no el índice.
    const f = analizarConsulta('autor:"Le Guin"');
    expect((await buscarTexto(f.texto, { filtros: f })).map((x) => x.titulo)).toEqual(['Libro']);
  });

  it('reemplaza el conjunto de autores en vez de acumularlo', async () => {
    const l = await libro({
      titulo: 'Coescrito', autores: ['Uno', 'Dos'], idioma: 'spa', fuente: 'csv'
    }, 'fisico');
    await editarEdicion(l.edicionId, { titulo: 'Coescrito', autores: ['Tres'] });

    const filas = await db.execute(sql`
      select a.nombre from obra_autor oa join autor a on a.id = oa.autor_id
      where oa.obra_id = ${l.obraId}
    `);
    expect(filas.map((f) => f.nombre)).toEqual(['Tres']);
  });

  it('actualiza el título de la obra solo si es su única edición', async () => {
    const l = await libro({ ...MINIMO }, 'fisico');
    await editarEdicion(l.edicionId, { titulo: 'Título bueno', autores: [] });
    const [o] = await db.execute(sql`select titulo_canonico from obra where id = ${l.obraId}`);
    expect(o.titulo_canonico).toBe('Título bueno');
  });

  it('NO toca el título de la obra cuando hay varias ediciones', async () => {
    // Con varias, el título canónico es de la obra: cambiarlo desde una de
    // ellas sería decidir por las otras.
    const l = await libro({
      titulo: 'Rayuela', autores: ['Julio Cortázar'], idioma: 'spa', fuente: 'csv'
    }, 'fisico');
    await altaLibro(
      { titulo: 'Rayuela', autores: ['Julio Cortázar'], idioma: 'eng', fuente: 'csv' },
      await resolver({ titulo: 'Rayuela', autores: ['Julio Cortázar'], idioma: 'eng', fuente: 'csv' })
    );

    await editarEdicion(l.edicionId, { titulo: 'Rayuela (edición crítica)', autores: ['Julio Cortázar'] });
    const [o] = await db.execute(sql`select titulo_canonico from obra where id = ${l.obraId}`);
    expect(o.titulo_canonico).toBe('Rayuela');
  });

  it('la portada propia va a su columna y NUNCA a la de Calibre', async () => {
    const l = await libro({ ...MINIMO }, 'fisico');
    await ponerPortadaExterna(l.edicionId, 'abc123.webp');

    const [e] = await db.select().from(edicion).where(eq(edicion.id, l.edicionId));
    expect(e.portadaExternaRuta).toBe('abc123.webp');
    // `portadaRuta` pertenece a la biblioteca de Calibre y se queda como estaba.
    expect(e.portadaRuta).toBeNull();
  });
});

describe('aplicar una propuesta de un proveedor', () => {
  beforeEach(limpiarTablas);

  const completa: LibroEntrante = {
    titulo: 'Drácula', autores: ['Bram Stoker'], idioma: 'spa', fuente: 'calibre',
    editorial: 'Valdemar', anio: 1998, paginas: 512, sinopsis: 'Un conde de los Cárpatos.'
  };

  /**
   * El defecto que esto fija: `editarEdicion` es sobrescritura total —y tiene
   * que serlo, porque es la misma función del formulario de «Editar ficha»,
   * donde vaciar el año significa vaciarlo—. Aplicando una PROPUESTA eso era
   * destructivo: Goodreads solo aporta título, autor y portada por diseño, así
   * que confirmar su propuesta sobre una ficha completa dejaba año, páginas,
   * editorial y sinopsis en cero. El usuario apretaba un botón para ganar datos
   * y perdía los que tenía.
   */
  it('no borra lo que la propuesta no trae', async () => {
    const alta = await libro(completa, 'fisico');

    await aplicarPropuestaAEdicion(alta.edicionId, {
      titulo: 'Drácula (edición anotada)',
      autores: ['Bram Stoker'],
      editorial: null, anio: null, paginas: null, sinopsis: null,
      idioma: 'spa', isbn: null
    });

    const [despues] = await db.select().from(edicion).where(eq(edicion.id, alta.edicionId));
    expect(despues).toMatchObject({
      titulo: 'Drácula (edición anotada)',
      editorial: 'Valdemar',
      anio: 1998,
      paginas: 512,
      sinopsis: 'Un conde de los Cárpatos.'
    });
  });

  it('reemplaza lo que la propuesta sí trae', async () => {
    const alta = await libro(completa, 'fisico');

    await aplicarPropuestaAEdicion(alta.edicionId, {
      titulo: 'Drácula', autores: ['Bram Stoker'],
      editorial: 'Cátedra', anio: 2005, paginas: 600, sinopsis: 'Otra sinopsis.',
      idioma: 'spa', isbn: null
    });

    const [despues] = await db.select().from(edicion).where(eq(edicion.id, alta.edicionId));
    expect(despues).toMatchObject({
      editorial: 'Cátedra', anio: 2005, paginas: 600, sinopsis: 'Otra sinopsis.'
    });
  });

  /**
   * `reemplazarAutores` borra todas las filas de `obra_autor` antes de
   * reinsertar, y los autores cuelgan de la OBRA: una propuesta sin autores
   * —Inventaire nunca los trae— dejaba sin autor también a sus traducciones.
   */
  it('conserva los autores si la propuesta no trae ninguno', async () => {
    const alta = await libro(completa, 'fisico');

    await aplicarPropuestaAEdicion(alta.edicionId, {
      titulo: 'Drácula', autores: [], idioma: 'spa', isbn: null
    });

    const [despues] = await db.select().from(edicion).where(eq(edicion.id, alta.edicionId));
    expect(despues.autoresTexto).toBe('Bram Stoker');
  });

  /**
   * `und` es «pregunté y no me lo dijeron», no un idioma. Pisar con eso el
   * `eng` de una edición importada de Calibre sería perder un dato bueno por
   * uno que no lo es.
   */
  it('no pisa el idioma con «sin determinar»', async () => {
    const alta = await libro({ ...completa, idioma: 'eng', titulo: 'Dracula' }, 'fisico');

    await aplicarPropuestaAEdicion(alta.edicionId, {
      titulo: 'Dracula', autores: ['Bram Stoker'], idioma: 'und', isbn: null
    });

    const [despues] = await db.select().from(edicion).where(eq(edicion.id, alta.edicionId));
    expect(despues.idioma).toBe('eng');
  });
});
