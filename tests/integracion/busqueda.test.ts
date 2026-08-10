import { describe, it, expect, beforeEach } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '../../src/lib/server/db';
import { localizacion, usuario, ejemplar, sitio, edicion } from '../../src/lib/server/db/schema';
import { resolver, altaLibro, type LibroEntrante } from '../../src/lib/server/catalogo/resolver';
import { buscarTexto } from '../../src/lib/server/busqueda/texto';
import { analizarConsulta } from '../../src/lib/server/busqueda/consulta';
import { limpiarTablas } from '../ayudas/db';

async function sembrar(libro: LibroEntrante) {
  return altaLibro(libro, await resolver(libro));
}

async function biblioteca() {
  const [casa] = await db.insert(localizacion).values({ nombre: 'Casa' }).returning();
  const [u] = await db.insert(usuario).values({
    nombre: 'Fede', email: 'f@e.com', hashPassword: 'x', localizacionId: casa.id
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

describe('búsqueda con filtros', () => {
  beforeEach(limpiarTablas);

  it('acota por autor con un prefijo, sin texto libre', async () => {
    // `autor:borges` a secas es una consulta legítima: antes devolvía vacío
    // porque el índice de texto no tenía nada que buscar.
    await biblioteca();
    const f = analizarConsulta('autor:cortazar');
    const r = await buscarTexto(f.texto, { filtros: f });
    expect(r.map((x) => x.titulo)).toEqual(['Rayuela']);
  });

  it('combina un prefijo con el texto libre, restando', async () => {
    await biblioteca();
    // «Macondo» sale en la sinopsis de Cien años, no en la de Rayuela.
    const f = analizarConsulta('autor:cortazar Macondo');
    expect(await buscarTexto(f.texto, { filtros: f })).toEqual([]);
  });

  it('el autor se compara sin acentos, como el índice de texto', async () => {
    await biblioteca();
    const f = analizarConsulta('autor:"garcia marquez"');
    const r = await buscarTexto(f.texto, { filtros: f });
    expect(r.map((x) => x.titulo)).toEqual(['Cien años de soledad']);
  });

  it('acota por idioma y por año', async () => {
    await biblioteca();
    const eng = analizarConsulta('idioma:eng');
    expect((await buscarTexto(eng.texto, { filtros: eng })).map((x) => x.titulo)).toEqual(['Dune']);
  });

  it('acota por rango de años', async () => {
    await limpiarTablas();
    await sembrar({ titulo: 'Viejo', autores: ['A A'], idioma: 'spa', anio: 1950, fuente: 'csv' });
    await sembrar({ titulo: 'Medio', autores: ['B B'], idioma: 'spa', anio: 1995, fuente: 'csv' });
    await sembrar({ titulo: 'Nuevo', autores: ['C C'], idioma: 'spa', anio: 2020, fuente: 'csv' });

    const f = analizarConsulta('anio:1990-1999');
    expect((await buscarTexto(f.texto, { filtros: f })).map((x) => x.titulo)).toEqual(['Medio']);
  });

  it('acota por formato mirando los ejemplares, no la edición', async () => {
    const { u, cien } = await biblioteca();
    // `biblioteca()` deja Cien años con ejemplar físico y Dune con digital.
    const fisico = await buscarTexto('', { filtros: { texto: '', formato: 'fisico' } });
    expect(fisico.map((x) => x.titulo)).toEqual(['Cien años de soledad']);
    expect(cien!.edicionId).toBeGreaterThan(0);
    expect(u.id).toBeGreaterThan(0);

    const digital = await buscarTexto('', { filtros: { texto: '', formato: 'digital' } });
    expect(digital.map((x) => x.titulo)).toEqual(['Dune']);
  });

  it('sin texto ordena alfabéticamente, no por relevancia', async () => {
    // `ts_rank` contra una consulta vacía da 0 para todas las filas, así que
    // el resultado saldría en el orden físico de la tabla, que no es ninguno.
    await biblioteca();
    const f = analizarConsulta('idioma:spa');
    const r = await buscarTexto(f.texto, { filtros: f });
    expect(r.map((x) => x.titulo)).toEqual(['Cien años de soledad', 'Rayuela']);
  });

  it('sin texto y sin filtros no devuelve el catálogo entero', async () => {
    await biblioteca();
    expect(await buscarTexto('', { filtros: { texto: '' } })).toEqual([]);
  });

  describe('acotar por dónde está', () => {
    /**
     * Dos casas con un estante cada una, y Cien años en la primera. Rayuela
     * queda con un físico SIN sitio, que es el caso que en producción no existe
     * —los 7 tienen— y que sin embargo la columna admite.
     */
    async function conSitios() {
      const { u, cien } = await biblioteca();
      const [casa] = await db.select().from(localizacion).where(eq(localizacion.nombre, 'Casa'));
      const [padres] = await db.insert(localizacion)
        .values({ nombre: 'Casa de mis padres' }).returning();
      const [estante] = await db.insert(sitio)
        .values({ localizacionId: casa!.id, nombre: 'estante 3' }).returning();
      const [living] = await db.insert(sitio)
        .values({ localizacionId: padres.id, nombre: 'living' }).returning();

      await db.update(ejemplar).set({ sitioId: estante.id })
        .where(eq(ejemplar.edicionId, cien!.edicionId));

      return { u, cien, casa: casa!, padres, estante, living };
    }

    it('encuentra por localización mirando los ejemplares', async () => {
      const { casa } = await conSitios();
      const r = await buscarTexto('', {
        filtros: { texto: '', formato: 'fisico', localizacionId: casa.id }
      });
      expect(r.map((x) => x.titulo)).toEqual(['Cien años de soledad']);
    });

    it('baja hasta el sitio', async () => {
      const { estante, living } = await conSitios();
      const enEstante = await buscarTexto('', {
        filtros: { texto: '', formato: 'fisico', sitioId: estante.id }
      });
      expect(enEstante.map((x) => x.titulo)).toEqual(['Cien años de soledad']);

      const enLiving = await buscarTexto('', {
        filtros: { texto: '', formato: 'fisico', sitioId: living.id }
      });
      expect(enLiving).toEqual([]);
    });

    it('no devuelve nada de una localización vacía', async () => {
      const { padres } = await conSitios();
      const r = await buscarTexto('', {
        filtros: { texto: '', formato: 'fisico', localizacionId: padres.id }
      });
      expect(r).toEqual([]);
    });

    it('deja afuera los digitales, que no están en ninguna casa', async () => {
      // Dune tiene ejemplar digital y ninguno físico. `ejemplar_digital_ck` le
      // prohíbe tener sitio, así que ninguna localización puede reclamarlo.
      const { casa } = await conSitios();
      const r = await buscarTexto('', { filtros: { texto: '', localizacionId: casa.id } });
      expect(r.map((x) => x.titulo)).not.toContain('Dune');
    });

    it('deja afuera un físico sin sitio', async () => {
      const { u } = await conSitios();
      const [rayuela] = await db.select().from(edicion)
        .where(eq(edicion.titulo, 'Rayuela'));
      await db.insert(ejemplar).values({
        edicionId: rayuela!.id, propietarioId: u.id, tipo: 'fisico'
      });

      const todas = await Promise.all(
        (await db.select().from(localizacion)).map((l) =>
          buscarTexto('', { filtros: { texto: '', localizacionId: l.id } }))
      );
      expect(todas.flat().map((x) => x.titulo)).not.toContain('Rayuela');
    });

    it('un ejemplar prestado sigue estando en su sitio', async () => {
      // No se le quita de las manos a quien lo tiene, pero el estante al que va
      // a volver sigue siendo el suyo.
      const { casa, cien } = await conSitios();
      await db.update(ejemplar).set({ estado: 'prestado' })
        .where(eq(ejemplar.edicionId, cien!.edicionId));

      const r = await buscarTexto('', { filtros: { texto: '', localizacionId: casa.id } });
      expect(r.map((x) => x.titulo)).toEqual(['Cien años de soledad']);
    });

    it('un ejemplar retirado ya no está en ningún lado', async () => {
      // `ejemplar_retirado_ck` obliga a soltar el sitio al retirar —por eso el
      // update pone las dos cosas—, y de ahí sale gratis que el filtro no lo
      // encuentre: no hay un `retirado_en is null` en la consulta.
      const { casa, cien } = await conSitios();
      await db.update(ejemplar).set({ retiradoEn: new Date(), sitioId: null })
        .where(eq(ejemplar.edicionId, cien!.edicionId));

      const r = await buscarTexto('', { filtros: { texto: '', localizacionId: casa.id } });
      expect(r).toEqual([]);
    });
  });
});
