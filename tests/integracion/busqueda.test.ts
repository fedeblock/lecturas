import { describe, it, expect, beforeEach } from 'vitest';
import { db } from '../../src/lib/server/db';
import { hogar, usuario, ejemplar } from '../../src/lib/server/db/schema';
import { resolver, altaLibro, type LibroEntrante } from '../../src/lib/server/catalogo/resolver';
import { buscarTexto } from '../../src/lib/server/busqueda/texto';
import { limpiarTablas } from '../ayudas/db';

async function sembrar(libro: LibroEntrante) {
  return altaLibro(libro, await resolver(libro));
}

async function biblioteca() {
  const [casa] = await db.insert(hogar).values({ nombre: 'Casa' }).returning();
  const [u] = await db.insert(usuario).values({
    nombre: 'Fede', email: 'f@e.com', hashPassword: 'x', hogarId: casa.id
  }).returning();

  const cien = await sembrar({
    titulo: 'Cien años de soledad', autores: ['Gabriel García Márquez'], idioma: 'spa',
    sinopsis: 'La saga de los Buendía en el pueblo de Macondo.', fuente: 'csv'
  });
  await sembrar({
    titulo: 'Rayuela', autores: ['Julio Cortázar'], idioma: 'spa',
    sinopsis: 'La Maga y Oliveira en París.', fuente: 'csv'
  });
  const dune = await sembrar({
    titulo: 'Dune', autores: ['Frank Herbert'], idioma: 'eng',
    sinopsis: 'Paul Atreides on the desert planet Arrakis.', fuente: 'calibre'
  });

  await db.insert(ejemplar).values({
    edicionId: cien!.edicionId, propietarioId: u.id, tipo: 'fisico'
  });
  await db.insert(ejemplar).values({
    edicionId: dune!.edicionId, propietarioId: u.id, tipo: 'digital', calibreBookId: 1
  });

  return { u, cien, dune };
}

describe('buscarTexto', () => {
  beforeEach(limpiarTablas);

  it('encuentra por título', async () => {
    await biblioteca();
    const r = await buscarTexto('rayuela');
    expect(r).toHaveLength(1);
    expect(r[0].titulo).toBe('Rayuela');
  });

  it('encuentra por una palabra de la sinopsis', async () => {
    await biblioteca();
    const r = await buscarTexto('Macondo');
    expect(r[0].titulo).toBe('Cien años de soledad');
  });

  it('ignora acentos y mayúsculas de la consulta', async () => {
    await biblioteca();
    expect(await buscarTexto('MACONDO')).toHaveLength(1);
    expect((await buscarTexto('anos')).length).toBeGreaterThan(0);
  });

  it('aplica el stemming del español', async () => {
    await biblioteca();
    // "pueblos" debe encontrar "pueblo": espanol_sin_acentos hereda
    // spanish_stem de la configuración 'spanish' que copia.
    expect(await buscarTexto('pueblos')).toHaveLength(1);
  });

  it('indica qué formatos hay de cada resultado', async () => {
    await biblioteca();
    const [cien] = await buscarTexto('Macondo');
    expect(cien.tieneFisico).toBe(true);
    expect(cien.tieneDigital).toBe(false);

    const [dune] = await buscarTexto('Arrakis');
    expect(dune.tieneDigital).toBe(true);
    expect(dune.tieneFisico).toBe(false);

    // Rayuela no tiene ningún ejemplar: bool_or sobre un conjunto vacío da
    // NULL, que el mapeo a TypeScript debe convertir en false, no en null.
    const [rayuela] = await buscarTexto('Rayuela');
    expect(rayuela.tieneFisico).toBe(false);
    expect(rayuela.tieneDigital).toBe(false);
  });

  it('encuentra por el apellido del autor, aunque la consulta vaya sin tilde', async () => {
    await biblioteca();

    // Prueba dos cosas a la vez, y las dos son la razón de ser de la columna
    // `edicion.autores_texto` (migración 0010):
    //
    // 1. Que los autores estén en el índice. Antes de esa migración el
    //    tsvector solo cubría título, editorial y sinopsis: "Cortázar" no
    //    aparece en ninguno de los tres para Rayuela, así que esta consulta
    //    devolvía cero — la búsqueda más frecuente contra una biblioteca
    //    personal no encontraba nada.
    // 2. Que la configuración 'espanol_sin_acentos' siga plegando acentos de
    //    punta a punta: el nombre se guarda como 'Julio Cortázar' y se busca
    //    como 'cortazar', sin tilde y en minúsculas.
    const r = await buscarTexto('cortazar');
    expect(r).toHaveLength(1);
    expect(r[0].titulo).toBe('Rayuela');

    // El nombre completo también, para que no dependa de una sola palabra.
    expect(await buscarTexto('Julio Cortazar')).toHaveLength(1);
  });

  it('una edición colgada de una obra existente indexa TODOS los autores de la obra', async () => {
    await biblioteca();

    // La rama `obra-existente` de `altaLibro` (título y autor iguales, idioma
    // distinto: la traducción de un libro que ya está) NO inserta filas en
    // `obra_autor`: la edición nueva se cuelga de la obra que ya los tiene. Si
    // `autores_texto` se escribiera desde los autores del libro ENTRANTE, una
    // traducción citando a un solo autor indexaría solo a ése, mientras
    // `buscarTexto` seguiría mostrando los dos (esa columna sale del join con
    // `obra_autor`). Se indexaría una cosa y se mostraría otra, y la
    // aplicación seguiría una regla distinta de la del relleno de la
    // migración 0010.
    const coescrito: LibroEntrante = {
      titulo: 'Manual de zoología fantástica',
      autores: ['Jorge Luis Borges', 'Margarita Guerrero'],
      idioma: 'spa', fuente: 'csv'
    };
    await sembrar(coescrito);

    // Misma obra, otro idioma, citando a un solo autor.
    await sembrar({ ...coescrito, autores: ['Jorge Luis Borges'], idioma: 'eng' });

    // Las DOS ediciones tienen que aparecer al buscar a la coautora.
    const r = await buscarTexto('Guerrero');
    expect(r).toHaveLength(2);
    expect(r.every((f) => f.autores.includes('Margarita Guerrero'))).toBe(true);
  });

  it('incluye los autores en el resultado', async () => {
    await biblioteca();
    const [r] = await buscarTexto('Rayuela');
    expect(r.autores).toContain('Cortázar');
  });

  it('devuelve vacío sin error para una consulta vacía o sin resultados', async () => {
    await biblioteca();
    expect(await buscarTexto('')).toEqual([]);
    expect(await buscarTexto('   ')).toEqual([]);
    expect(await buscarTexto('zzzzqqq')).toEqual([]);
  });

  it('no revienta con caracteres especiales', async () => {
    await biblioteca();
    await expect(buscarTexto("' | & ! :*")).resolves.toBeDefined();
  });

  it('respeta el límite', async () => {
    await biblioteca();

    // Los tres libros de biblioteca() no comparten ninguna palabra de
    // contenido, así que ninguna consulta real distingue el límite del
    // tamaño del corpus. Se siembran dos libros más con una palabra
    // inventada en común, para que haya más de un resultado que limitar.
    const palabra = 'zorlindria';
    await sembrar({
      titulo: 'Ensayo Uno', autores: ['Autor Uno'], idioma: 'spa',
      sinopsis: `Un estudio sobre la ${palabra} en la literatura.`, fuente: 'csv'
    });
    await sembrar({
      titulo: 'Ensayo Dos', autores: ['Autor Dos'], idioma: 'spa',
      sinopsis: `Otra mirada sobre la ${palabra} y sus efectos.`, fuente: 'csv'
    });

    expect(await buscarTexto(palabra)).toHaveLength(2);
    expect(await buscarTexto(palabra, { limite: 1 })).toHaveLength(1);
  });

  it('acota límite y desplazamiento fuera de rango en vez de fallar', async () => {
    await biblioteca();

    // limite y desplazamiento suelen llegar de un query string: un valor
    // negativo o NaN no debe convertirse en un LIMIT/OFFSET inválido para
    // Postgres, sino acotarse a un valor razonable.
    expect(await buscarTexto('Macondo', { limite: -1 })).toHaveLength(1);
    expect(await buscarTexto('Macondo', { limite: Number.NaN })).toHaveLength(1);
    expect(await buscarTexto('Macondo', { desplazamiento: -5 })).toHaveLength(1);
  });
});

it('indica si el resultado tiene portada, para no pedir imágenes que no existen', async () => {
  await limpiarTablas();
  await sembrar({
    titulo: 'Dune', autores: ['Frank Herbert'], idioma: 'spa', fuente: 'calibre',
    sinopsis: 'Arrakis y las especias.', portadaRuta: 'Frank Herbert/Dune (1)/cover.jpg'
  });
  await sembrar({
    titulo: 'Rayuela', autores: ['Julio Cortázar'], idioma: 'spa', fuente: 'manual',
    sinopsis: 'Arrakis no aparece, pero la palabra sí.'
  });

  const r = await buscarTexto('Arrakis');
  expect(r.find((x) => x.titulo === 'Dune')?.tienePortada).toBe(true);
  expect(r.find((x) => x.titulo === 'Rayuela')?.tienePortada).toBe(false);
});
