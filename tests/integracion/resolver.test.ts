import { describe, it, expect, beforeEach } from 'vitest';
import { db } from '../../src/lib/server/db';
import { edicion, obra, revisionDuplicado } from '../../src/lib/server/db/schema';
import { resolver, altaLibro, type LibroEntrante } from '../../src/lib/server/catalogo/resolver';
import { limpiarTablas } from '../ayudas/db';

const dune: LibroEntrante = {
  titulo: 'Dune', autores: ['Frank Herbert'], idioma: 'spa',
  isbn: '9788497596428', fuente: 'calibre'
};

async function sembrar(libro: LibroEntrante) {
  const r = await resolver(libro);
  return altaLibro(libro, r);
}

describe('resolver', () => {
  beforeEach(limpiarTablas);

  it('un catálogo vacío devuelve nuevo', async () => {
    expect((await resolver(dune)).tipo).toBe('nuevo');
  });

  it('mismo ISBN y mismo título normalizado devuelve la edición existente', async () => {
    const alta = await sembrar(dune);
    const r = await resolver({ ...dune, titulo: 'DUNE' });
    expect(r).toMatchObject({ tipo: 'edicion-existente', edicionId: alta!.edicionId });
  });

  it('funde El libro del cementerio con su variante (Spanish Edition)', async () => {
    const original: LibroEntrante = {
      titulo: 'El libro del cementerio', autores: ['Neil Gaiman'],
      idioma: 'spa', isbn: '9788499180304', fuente: 'calibre'
    };
    const alta = await sembrar(original);
    const r = await resolver({ ...original, titulo: 'El Libro Del Cementerio (Spanish Edition)' });
    expect(r).toMatchObject({ tipo: 'edicion-existente', edicionId: alta!.edicionId });
  });

  // El caso crítico: seis tomos con el mismo ISBN NO deben fundirse.
  it('manda a revisión dos tomos distintos que comparten ISBN', async () => {
    const tomo1: LibroEntrante = {
      titulo: 'La comédie humaine Livre 1, Tome 1', autores: ['Honoré de Balzac'],
      idioma: 'fra', isbn: '1412175275', fuente: 'calibre'
    };
    await sembrar(tomo1);
    const r = await resolver({ ...tomo1, titulo: 'La comédie humaine Livre 4' });
    expect(r.tipo).toBe('revisar');
    if (r.tipo === 'revisar') {
      expect(r.motivo).toContain('ISBN');
      expect(r.candidatos).toHaveLength(1);
    }
  });

  it('un caso enviado a revisión no crea ninguna edición', async () => {
    const tomo1: LibroEntrante = {
      titulo: 'La comédie humaine Livre 1, Tome 1', autores: ['Honoré de Balzac'],
      idioma: 'fra', isbn: '1412175275', fuente: 'calibre'
    };
    await sembrar(tomo1);
    await sembrar({ ...tomo1, titulo: 'La comédie humaine Livre 4' });
    expect(await db.select().from(edicion)).toHaveLength(1);
  });

  it('mismo título y autor sin ISBN devuelve la edición existente', async () => {
    const sinIsbn: LibroEntrante = {
      titulo: 'Rayuela', autores: ['Julio Cortázar'], idioma: 'spa', isbn: null, fuente: 'csv'
    };
    const alta = await sembrar(sinIsbn);
    const r = await resolver({ ...sinIsbn, titulo: 'RAYUELA' });
    expect(r).toMatchObject({ tipo: 'edicion-existente', edicionId: alta!.edicionId });
  });

  it('mismo título y autor en otro idioma es una edición nueva de la misma obra', async () => {
    const es: LibroEntrante = {
      titulo: 'Dune', autores: ['Frank Herbert'], idioma: 'spa', isbn: null, fuente: 'csv'
    };
    const alta = await sembrar(es);
    const r = await resolver({ ...es, idioma: 'eng', isbn: '9780441172719' });
    expect(r).toMatchObject({ tipo: 'obra-existente', obraId: alta!.obraId });

    const segunda = await altaLibro({ ...es, idioma: 'eng', isbn: '9780441172719' }, r);
    expect(segunda!.obraId).toBe(alta!.obraId);
    expect(segunda!.edicionId).not.toBe(alta!.edicionId);
    expect(await db.select().from(obra)).toHaveLength(1);
  });

  it('un título muy parecido sin ISBN va a revisión, no se funde', async () => {
    await sembrar({
      titulo: 'Cien años de soledad', autores: ['Gabriel García Márquez'],
      idioma: 'spa', isbn: null, fuente: 'csv'
    });
    const r = await resolver({
      titulo: 'Cien anos de soledad edicion conmemorativa',
      autores: ['Gabriel Garcia Marquez'], idioma: 'spa', isbn: null, fuente: 'csv'
    });
    expect(r.tipo).toBe('revisar');
  });

  it('NO funde Dune con Dune: Messiah', async () => {
    await sembrar({ titulo: 'Dune', autores: ['Frank Herbert'], idioma: 'eng', isbn: null, fuente: 'csv' });
    const r = await resolver({
      titulo: 'Dune: Messiah', autores: ['Frank Herbert'], idioma: 'eng', isbn: null, fuente: 'csv'
    });
    expect(r.tipo).not.toBe('edicion-existente');
  });

  it('un caso con ISBN duplicado queda encolado con motivo, candidato y payload correctos', async () => {
    const tomo1: LibroEntrante = {
      titulo: 'La comédie humaine Livre 1, Tome 1', autores: ['Honoré de Balzac'],
      idioma: 'fra', isbn: '1412175275', fuente: 'calibre'
    };
    const alta = await sembrar(tomo1);
    await sembrar({ ...tomo1, titulo: 'La comédie humaine Livre 4' });

    const filas = await db.select().from(revisionDuplicado);
    expect(filas).toHaveLength(1);
    const [fila] = filas;
    expect(fila.motivo).toContain('ISBN');
    expect(fila.candidatos).toHaveLength(1);
    expect(fila.candidatos[0].edicionId).toBe(alta!.edicionId);
    expect((fila.payload as LibroEntrante).titulo).toBe('La comédie humaine Livre 4');
  });

  it('un caso de la vía difusa queda encolado con el candidato correcto', async () => {
    const alta = await sembrar({
      titulo: 'Cien años de soledad', autores: ['Gabriel García Márquez'],
      idioma: 'spa', isbn: null, fuente: 'csv'
    });
    await sembrar({
      titulo: 'Cien anos de soledad edicion conmemorativa',
      autores: ['Gabriel Garcia Marquez'], idioma: 'spa', isbn: null, fuente: 'csv'
    });

    const filas = await db.select().from(revisionDuplicado);
    expect(filas).toHaveLength(1);
    expect(filas[0].candidatos[0].edicionId).toBe(alta!.edicionId);
    expect(filas[0].candidatos[0].titulo).toBe('Cien años de soledad');
  });

  it('un caso sin resolver no se vuelve a encolar en corridas repetidas', async () => {
    const tomo1: LibroEntrante = {
      titulo: 'La comédie humaine Livre 1, Tome 1', autores: ['Honoré de Balzac'],
      idioma: 'fra', isbn: '1412175275', fuente: 'calibre'
    };
    await sembrar(tomo1);
    const conflictivo: LibroEntrante = { ...tomo1, titulo: 'La comédie humaine Livre 4' };

    await sembrar(conflictivo);
    const [original] = await db.select().from(revisionDuplicado);

    await sembrar(conflictivo);
    const filas = await db.select().from(revisionDuplicado);

    expect(filas).toHaveLength(1);
    expect(filas[0].id).toBe(original.id);
  });

  // El caso crítico de la guarda: deduplicar solo por ISBN haría desaparecer
  // los tomos 3 a 6 de La comédie humaine sin dejar rastro ni en el catálogo
  // ni en la cola.
  it('encola cada tomo que comparte ISBN, no solo el primero', async () => {
    const tomo1: LibroEntrante = {
      titulo: 'La comédie humaine Livre 1, Tome 1', autores: ['Honoré de Balzac'],
      idioma: 'fra', isbn: '1412175275', fuente: 'calibre'
    };
    await sembrar(tomo1);

    const tomo4: LibroEntrante = { ...tomo1, titulo: 'La comédie humaine Livre 4' };
    const tomo5: LibroEntrante = { ...tomo1, titulo: 'La comédie humaine Livre 5' };
    await sembrar(tomo4);
    await sembrar(tomo5);
    await sembrar(tomo5); // el mismo tomo 5 otra vez, mismo ISBN: no debe duplicarse

    const filas = await db.select().from(revisionDuplicado);
    expect(filas).toHaveLength(2);
    const titulos = filas.map((f) => (f.payload as LibroEntrante).titulo).sort();
    expect(titulos).toEqual(['La comédie humaine Livre 4', 'La comédie humaine Livre 5']);

    expect(await db.select().from(edicion)).toHaveLength(1);
  });
});
