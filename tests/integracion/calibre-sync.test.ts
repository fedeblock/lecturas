import { describe, it, expect, beforeEach } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '../../src/lib/server/db';
import {
  localizacion, usuario, edicion, ejemplar, revisionDuplicado, obra, obraAutor, autor,
  lectura, prestamo, tag, edicionTag, trabajoIndexacionSemantica
} from '../../src/lib/server/db/schema';
import { vincularTag } from '../../src/lib/server/catalogo/tags';
import { leerLibrosCalibre } from '../../src/lib/server/calibre/leer-metadata';
import { sincronizarCalibre } from '../../src/lib/server/calibre/sync';
import { crearLibreriaFixture } from '../ayudas/calibre-fixture';
import { limpiarTablas } from '../ayudas/db';

async function nombresDeTags(edicionId: number): Promise<string[]> {
  const filas = await db.select({ nombre: tag.nombre }).from(edicionTag)
    .innerJoin(tag, eq(tag.id, edicionTag.tagId))
    .where(eq(edicionTag.edicionId, edicionId));
  return filas.map(({ nombre }) => nombre).sort();
}

async function propietario() {
  const [casa] = await db.insert(localizacion).values({ nombre: 'Casa' }).returning();
  const [u] = await db.insert(usuario).values({
    nombre: 'Fede', email: 'f@e.com', hashPassword: 'x', rol: 'admin', localizacionId: casa.id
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
    expect(libros[0].formatos.map((f) => f.formato)).toEqual(['EPUB', 'MOBI']);
  });

  it('devuelve el tamaño de cada formato', () => {
    const dir = crearLibreriaFixture([{
      id: 1, title: 'El castillo de los Cárpatos', author: 'Verne, Julio',
      formats: [{ formato: 'EPUB', bytes: 239899 }, { formato: 'PDF', bytes: 499106 }]
    }]);
    expect(leerLibrosCalibre(dir)[0].formatos).toEqual([
      { formato: 'EPUB', bytes: 239899 },
      { formato: 'PDF', bytes: 499106 }
    ]);
  });

  // Calibre los devuelve en orden de inserción, que no es ningún orden útil.
  // Antes la ficha descargaba formatos[0] a ciegas, así que el orden decide
  // qué recibe quien pulsa "Descargar" sin elegir.
  it('ordena los formatos por preferencia de lectura, no como los trae Calibre', () => {
    const dir = crearLibreriaFixture([{
      id: 1, title: 'El castillo de los Cárpatos', author: 'Verne, Julio',
      formats: ['DOC', 'PDF', 'EPUB']
    }]);
    expect(leerLibrosCalibre(dir)[0].formatos.map((f) => f.formato))
      .toEqual(['EPUB', 'PDF', 'DOC']);
  });

  it('conserva la fila de tamaño cero que trae la biblioteca real', () => {
    const dir = crearLibreriaFixture([{
      id: 1, title: 'M. El hombre de la providencia', author: 'Scurati, Antonio',
      formats: [{ formato: 'EPUB', bytes: 0 }]
    }]);
    expect(leerLibrosCalibre(dir)[0].formatos).toEqual([{ formato: 'EPUB', bytes: 0 }]);
  });

  it('devuelve la ruta de la portada, relativa a la raíz de la biblioteca', () => {
    const dir = crearLibreriaFixture([
      { id: 1, title: 'Dune', author: 'Frank Herbert', cover: true }
    ]);
    expect(leerLibrosCalibre(dir)[0].portadaRuta).toBe('Frank Herbert/Dune (1)/cover.jpg');
  });

  // 2 de los 2056 libros reales no tienen portada. La ficha necesita un
  // estado de marcador de posición, igual que con el tamaño desconocido.
  it('devuelve null cuando el libro no tiene portada', () => {
    const dir = crearLibreriaFixture([
      { id: 1, title: 'Sin portada', author: 'Nadie', cover: false }
    ]);
    expect(leerLibrosCalibre(dir)[0].portadaRuta).toBeNull();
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

  it('extrae el año de publicación de pubdate', () => {
    const dir = crearLibreriaFixture([{
      id: 1, title: 'Dune', author: 'Herbert, Frank',
      pubdate: '2005-11-14 23:00:00+00:00'
    }]);
    expect(leerLibrosCalibre(dir)[0].anio).toBe(2005);
  });

  it('trata el centinela 0101 de Calibre como año desconocido', () => {
    // Calibre escribe '0101-01-01' cuando la fecha no se conoce. Son 272 de
    // los 2056 libros de esta biblioteca: sin esto, el índice de años
    // tendría un año 101 con 272 libros adentro.
    const dir = crearLibreriaFixture([
      { id: 1, title: 'Sin fecha', author: 'Autor, Un', pubdate: '0101-01-01 00:00:00+00:00' },
      { id: 2, title: 'Sin fecha tampoco', author: 'Autor, Otro', pubdate: '0100-01-01 00:00:00+00:00' }
    ]);
    const libros = leerLibrosCalibre(dir);
    expect(libros[0].anio).toBeNull();
    expect(libros[1].anio).toBeNull();
  });

  it('corrige el desfase de zona horaria del 31 de diciembre', () => {
    // Calibre guarda la medianoche LOCAL convertida a UTC. Un libro de 2006
    // cuya fecha solo se conoce por el año queda escrito como
    // '2005-12-31 23:00:00+00:00'. Son 324 libros de esta biblioteca: sin
    // corregirlo, todos caen un año antes del que muestra Calibre.
    const dir = crearLibreriaFixture([
      { id: 1, title: 'Uno', author: 'A, A', pubdate: '2005-12-31 23:00:00+00:00' },
      { id: 2, title: 'Dos', author: 'B, B', pubdate: '2005-12-31 16:00:00+00:00' }
    ]);
    const libros = leerLibrosCalibre(dir);
    expect(libros[0].anio).toBe(2006);
    expect(libros[1].anio).toBe(2006);
  });

  it('no toca el año de una fecha que no roza el cambio de año', () => {
    // La corrección solo puede mover fechas dentro de las 12 horas previas al
    // 1 de enero. Cualquier otra queda como está, incluido un 31 de diciembre
    // temprano y un 1 de enero a medianoche UTC.
    const dir = crearLibreriaFixture([
      { id: 1, title: 'Uno', author: 'A, A', pubdate: '2010-01-01 00:00:00+00:00' },
      { id: 2, title: 'Dos', author: 'B, B', pubdate: '2010-12-31 09:00:00+00:00' },
      { id: 3, title: 'Tres', author: 'C, C', pubdate: '2010-06-15 12:00:00+00:00' }
    ]);
    expect(leerLibrosCalibre(dir).map((l) => l.anio)).toEqual([2010, 2010, 2010]);
  });

  it('descarta un año de publicación futuro, que siempre es un error de origen', () => {
    // Cuatro libros de esta biblioteca traen 2072, 2059, 2045 y 2027: son
    // desbordes de año de dos cifras en Calibre («Los lanzallamas», de 1931,
    // figura como 2071). Sin descartarlos, encabezan el índice de años.
    const proximo = new Date().getFullYear() + 5;
    const dir = crearLibreriaFixture([
      { id: 1, title: 'Futuro', author: 'A, A', pubdate: `${proximo}-05-04 23:00:00+00:00` },
      // El desborde llega justo al borde: '12-31 16:00' del año anterior se
      // corrige a `proximo` y recién ahí se descarta.
      { id: 2, title: 'Borde', author: 'B, B', pubdate: `${proximo - 1}-12-31 16:00:00+00:00` }
    ]);
    expect(leerLibrosCalibre(dir).map((l) => l.anio)).toEqual([null, null]);
  });

  it('acepta una fecha de publicación adelantada dentro del año que viene', () => {
    // Publicar en los últimos meses del año con fecha del siguiente es
    // legítimo y frecuente: el margen de un año lo deja pasar.
    const queViene = new Date().getFullYear() + 1;
    const dir = crearLibreriaFixture([
      { id: 1, title: 'Adelantado', author: 'A, A', pubdate: `${queViene}-03-01 12:00:00+00:00` }
    ]);
    expect(leerLibrosCalibre(dir)[0].anio).toBe(queViene);
  });

  it('deja el año en null si pubdate falta o es ilegible', () => {
    const dir = crearLibreriaFixture([
      { id: 1, title: 'Sin nada', author: 'A, A' },
      { id: 2, title: 'Basura', author: 'B, B', pubdate: 'no es una fecha' }
    ]);
    expect(leerLibrosCalibre(dir).map((l) => l.anio)).toEqual([null, null]);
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

    expect(resumen).toMatchObject({ leidos: 2, nuevos: 2 });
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

  it('guarda la ruta de la portada en la edición', async () => {
    const dir = crearLibreriaFixture([
      { id: 1, title: 'Dune', author: 'Frank Herbert', cover: true }
    ]);
    await sincronizarCalibre({ rutaLibreria: dir, propietarioId: await propietario() });

    const [e] = await db.select().from(edicion);
    expect(e.portadaRuta).toBe('Frank Herbert/Dune (1)/cover.jpg');
  });

  it('recoge una portada añadida en Calibre después del alta', async () => {
    const p = await propietario();
    await sincronizarCalibre({
      rutaLibreria: crearLibreriaFixture([{ id: 1, title: 'Dune', author: 'Frank Herbert' }]),
      propietarioId: p
    });
    expect((await db.select().from(edicion))[0].portadaRuta).toBeNull();

    const r = await sincronizarCalibre({
      rutaLibreria: crearLibreriaFixture([
        { id: 1, title: 'Dune', author: 'Frank Herbert', cover: true }
      ]),
      propietarioId: p
    });

    // Si `portadaRuta` no entrara en la huella, el espejo omitiría el libro y
    // la portada no llegaría nunca.
    expect(r).toMatchObject({ actualizados: 1, omitidos: 0 });
    expect((await db.select().from(edicion))[0].portadaRuta)
      .toBe('Frank Herbert/Dune (1)/cover.jpg');
  });

  it('los tomos que comparten ISBN entran todos, y el ISBN queda en uno', async () => {
    const dir = crearLibreriaFixture([
      { id: 1, title: 'La comédie humaine Livre 1, Tome 1', author: 'Honoré de Balzac', lang: 'fra', isbn: '1412175275' },
      { id: 2, title: 'La comédie humaine Livre 4', author: 'Honoré de Balzac', lang: 'fra', isbn: '1412175275' }
    ]);
    const resumen = await sincronizarCalibre({ rutaLibreria: dir, propietarioId: await propietario() });

    expect(resumen).toMatchObject({ nuevos: 2, conflictos: 1, fallidos: 0 });
    expect((await db.select().from(edicion)).map((e) => e.isbn13).filter(Boolean)).toHaveLength(1);
    expect(await db.select().from(ejemplar)).toHaveLength(2);
    expect(await db.select().from(revisionDuplicado)).toHaveLength(0);
  });

  // Calibre es la fuente de verdad: dos fichas allá son dos libros, por mucho
  // que se parezcan sus títulos.
  it('dos libros de títulos parecidos y mismo autor entran los dos', async () => {
    const dir = crearLibreriaFixture([
      { id: 1, title: 'Little Men', author: 'Louisa May Alcott' },
      { id: 2, title: 'Little Women', author: 'Louisa May Alcott' }
    ]);
    const resumen = await sincronizarCalibre({ rutaLibreria: dir, propietarioId: await propietario() });

    expect(resumen).toMatchObject({ nuevos: 2, fallidos: 0 });
    expect(await db.select().from(obra)).toHaveLength(2);
    expect(await db.select().from(revisionDuplicado)).toHaveLength(0);
  });

  it('un ISBN que ya tiene otro libro no impide enlazar por título y autor', async () => {
    const p = await propietario();
    await sincronizarCalibre({ propietarioId: p, rutaLibreria: crearLibreriaFixture([
      { id: 1, title: 'Dune', author: 'Frank Herbert', isbn: '1412175275' },
      { id: 2, title: 'Rayuela', author: 'Julio Cortázar' }
    ]) });

    const r = await sincronizarCalibre({ propietarioId: p, rutaLibreria: crearLibreriaFixture([
      { id: 1, title: 'Dune', author: 'Frank Herbert', isbn: '1412175275' },
      { id: 2, title: 'Rayuela', author: 'Julio Cortázar' },
      { id: 3, title: 'Rayuela', author: 'Julio Cortázar', isbn: '1412175275' }
    ]) });

    expect(r).toMatchObject({ nuevos: 1, fallidos: 0, conflictos: 1 });
    expect(await db.select().from(edicion)).toHaveLength(2);
    expect(await db.select().from(ejemplar)).toHaveLength(3);
  });

  it('cierra los casos de Calibre que quedaban en revisión, y solo esos', async () => {
    const caso = (fuente: string, titulo: string) => ({
      titulo, autores: 'Louisa May Alcott', motivo: 'viejo', candidatos: [],
      payload: { titulo, autores: ['Louisa May Alcott'], idioma: 'eng', fuente }
    });
    await db.insert(revisionDuplicado).values([
      caso('calibre', 'Little Women'), caso('goodreads', 'Jo\'s Boys')
    ]);
    const dir = crearLibreriaFixture([{ id: 1, title: 'Little Women', author: 'Louisa May Alcott' }]);

    await sincronizarCalibre({ rutaLibreria: dir, propietarioId: await propietario() });

    const filas = await db.select().from(revisionDuplicado);
    expect(Object.fromEntries(filas.map((f) => [f.titulo, f.resuelto])))
      .toEqual({ 'Little Women': true, "Jo's Boys": false });
  });

  it('un libro que desaparece de Calibre ya no cuenta como leído', async () => {
    /*
      Esta prueba fijaba lo CONTRARIO hasta el 06/08/2026: decía «no se borra ni
      se marca: sigue disponible». El motivo escrito entonces era que los ebooks
      de esta biblioteca son DRM-free y no se pierden, así que un ejemplar
      huérfano solo rompía la descarga.

      Se revirtió a petición: Calibre es la fuente de verdad de lo DIGITAL, y un
      libro borrado de ahí no debería seguir figurando en el catálogo. Lo que
      sigue valiendo del razonamiento viejo es que no se pierde nada humano — la
      edición, las lecturas y las notas se quedan, porque cuelgan de `edicion` y
      no del ejemplar. Ver el bloque de abajo, «borrar en Calibre borra el
      ebook», que es donde vive el comportamiento nuevo.
    */
    const p = await propietario();
    const conDos = crearLibreriaFixture([
      { id: 1, title: 'Dune', author: 'Frank Herbert' },
      { id: 2, title: 'Rayuela', author: 'Julio Cortázar' }
    ]);
    await sincronizarCalibre({ rutaLibreria: conDos, propietarioId: p });

    const conUno = crearLibreriaFixture([{ id: 1, title: 'Dune', author: 'Frank Herbert' }]);
    const resumen = await sincronizarCalibre({ rutaLibreria: conUno, propietarioId: p });

    // El que desapareció no cuenta como nuevo ni como existente: la corrida ni
    // lo mira en el bucle, porque ya no aparece en la lectura de Calibre. Sale
    // en `borrados`, que es un contador aparte.
    expect(resumen).toMatchObject({ leidos: 1, nuevos: 0, existentes: 1 });
  });

  it('cada libro leído cae en exactamente un contador', async () => {
    const dir = crearLibreriaFixture([
      { id: 1, title: 'Dune', author: 'Frank Herbert', isbn: '1412175275' },
      { id: 2, title: 'Otra cosa', author: 'Honoré de Balzac', isbn: '1412175275' },
      { id: 3, title: 'Rayuela', author: 'Julio Cortázar' }
    ]);
    const r = await sincronizarCalibre({ rutaLibreria: dir, propietarioId: await propietario() });
    expect(r.nuevos + r.actualizados + r.existentes).toBe(r.leidos);
  });

  it('una segunda corrida detecta un título corregido en Calibre y lo actualiza', async () => {
    const p = await propietario();
    const antes = crearLibreriaFixture([{ id: 1, title: 'Dnue', author: 'Frank Herbert' }]);
    await sincronizarCalibre({ rutaLibreria: antes, propietarioId: p });
    const [original] = await db.select().from(edicion);

    const despues = crearLibreriaFixture([{ id: 1, title: 'Dune', author: 'Frank Herbert' }]);
    const r = await sincronizarCalibre({ rutaLibreria: despues, propietarioId: p });

    expect(r).toMatchObject({ leidos: 1, nuevos: 0, actualizados: 1, existentes: 0 });

    const [e] = await db.select().from(edicion);
    expect(e.titulo).toBe('Dune');
    // El normalizado se mueve con el título: si se quedara atrás, el
    // resolvedor emparejaría por un título que ya no existe.
    expect(e.tituloNorm).toBe('dune');
    expect(e.actualizado.getTime()).toBeGreaterThan(original.actualizado.getTime());
    // Ninguna edición nueva: se corrige la que ya estaba.
    expect(await db.select().from(edicion)).toHaveLength(1);
  });

  it('completa una sinopsis que faltaba sin crear nada', async () => {
    const p = await propietario();
    const antes = crearLibreriaFixture([{ id: 1, title: 'Dune', author: 'Frank Herbert' }]);
    await sincronizarCalibre({ rutaLibreria: antes, propietarioId: p });

    const despues = crearLibreriaFixture([{
      id: 1, title: 'Dune', author: 'Frank Herbert',
      comments: '<p>Arrakis.</p>', publisher: 'Debolsillo'
    }]);
    const r = await sincronizarCalibre({ rutaLibreria: despues, propietarioId: p });

    expect(r.actualizados).toBe(1);
    const [e] = await db.select().from(edicion);
    expect(e.sinopsis).toBe('Arrakis.');
    expect(e.editorial).toBe('Debolsillo');
  });

  // La regla que define esta parte: completar y corregir, nunca borrar. Un
  // ejemplar digital puede colgar de una edición que creó el importador CSV
  // con datos más ricos, y una corrida de sync no puede vaciarla porque
  // Calibre sea más pobre.
  it('NO borra los campos que Calibre dejó de traer', async () => {
    const p = await propietario();
    const antes = crearLibreriaFixture([{
      id: 1, title: 'Dune', author: 'Frank Herbert',
      comments: 'Arrakis.', publisher: 'Debolsillo'
    }]);
    await sincronizarCalibre({ rutaLibreria: antes, propietarioId: p });
    const [original] = await db.select().from(edicion);

    const despues = crearLibreriaFixture([{ id: 1, title: 'Dune', author: 'Frank Herbert' }]);
    const r = await sincronizarCalibre({ rutaLibreria: despues, propietarioId: p });

    const [e] = await db.select().from(edicion);
    expect(e.sinopsis).toBe('Arrakis.');
    expect(e.editorial).toBe('Debolsillo');
    // Nada cambió de verdad, así que no cuenta como actualizado ni toca
    // la marca de tiempo.
    expect(r).toMatchObject({ actualizados: 0, existentes: 1 });
    expect(e.actualizado.getTime()).toBe(original.actualizado.getTime());
  });

  it('refleja un formato nuevo en el ejemplar', async () => {
    const p = await propietario();
    const antes = crearLibreriaFixture([
      { id: 1, title: 'Dune', author: 'Frank Herbert', formats: ['EPUB'] }
    ]);
    await sincronizarCalibre({ rutaLibreria: antes, propietarioId: p });

    const despues = crearLibreriaFixture([
      { id: 1, title: 'Dune', author: 'Frank Herbert', formats: ['EPUB', 'MOBI'] }
    ]);
    const r = await sincronizarCalibre({ rutaLibreria: despues, propietarioId: p });

    expect(r.actualizados).toBe(1);
    const [ej] = await db.select().from(ejemplar);
    expect((ej.formatos ?? []).map((f) => f.formato).sort()).toEqual(['EPUB', 'MOBI']);
  });

  it('refleja un fichero reemplazado en Calibre por otro de distinto tamaño', async () => {
    const p = await propietario();
    const antes = crearLibreriaFixture([
      { id: 1, title: 'Dune', author: 'Frank Herbert', formats: [{ formato: 'EPUB', bytes: 100 }] }
    ]);
    await sincronizarCalibre({ rutaLibreria: antes, propietarioId: p });

    const despues = crearLibreriaFixture([
      { id: 1, title: 'Dune', author: 'Frank Herbert', formats: [{ formato: 'EPUB', bytes: 250 }] }
    ]);
    const r = await sincronizarCalibre({ rutaLibreria: despues, propietarioId: p });

    expect(r.actualizados).toBe(1);
    const [ej] = await db.select().from(ejemplar);
    expect(ej.formatos).toEqual([{ formato: 'EPUB', bytes: 250 }]);
  });

  it('no cuenta como cambio que Calibre devuelva los formatos en otro orden', async () => {
    const p = await propietario();
    const antes = crearLibreriaFixture([
      { id: 1, title: 'Dune', author: 'Frank Herbert', formats: ['EPUB', 'MOBI'] }
    ]);
    await sincronizarCalibre({ rutaLibreria: antes, propietarioId: p });
    const [original] = await db.select().from(ejemplar);

    const despues = crearLibreriaFixture([
      { id: 1, title: 'Dune', author: 'Frank Herbert', formats: ['MOBI', 'EPUB'] }
    ]);
    const r = await sincronizarCalibre({ rutaLibreria: despues, propietarioId: p });

    expect(r).toMatchObject({ actualizados: 0, existentes: 1 });
    // No se reescribe: el primer formato de la lista es el que recibe quien
    // descarga sin elegir, y reordenarlo lo cambiaría sin motivo. Desde que
    // `ordenarFormatos` impone el orden al leer Calibre, esto se cumple ya en
    // la lectura; la comparación de `huellaFormatos` es la segunda defensa.
    const [ej] = await db.select().from(ejemplar);
    expect(ej.formatos).toEqual(original.formatos);
  });

  it('actualiza autores_texto sin reestructurar la autoría de la obra', async () => {
    const p = await propietario();
    const antes = crearLibreriaFixture([{ id: 1, title: 'Rayuela', author: 'Julio Cortasar' }]);
    await sincronizarCalibre({ rutaLibreria: antes, propietarioId: p });

    const despues = crearLibreriaFixture([{ id: 1, title: 'Rayuela', author: 'Julio Cortázar' }]);
    const r = await sincronizarCalibre({ rutaLibreria: despues, propietarioId: p });

    expect(r.actualizados).toBe(1);
    const [e] = await db.select().from(edicion);
    expect(e.autoresTexto).toBe('Julio Cortázar');

    // Deliberado: `obra_autor` no se toca y no se crean obras ni autores
    // nuevos. Reasignar la autoría de una obra que puede estar compartida
    // entre ediciones es una decisión de otro tamaño.
    expect(await db.select().from(obraAutor)).toHaveLength(1);
    expect(await db.select().from(obra)).toHaveLength(1);
    expect(await db.select().from(autor)).toHaveLength(1);
  });

  // Medido contra la biblioteca real: 20 ediciones reciben dos o tres libros
  // de Calibre (mismo ISBN y títulos que normalizan igual porque
  // `normalizarTitulo` descarta el paréntesis final). Sin esta guarda se
  // turnaban el título en cada corrida — 41 "actualizados" perpetuos.
  it('no pisa los metadatos de una edición que comparten varios libros de Calibre', async () => {
    const p = await propietario();
    const antes = crearLibreriaFixture([
      { id: 1, title: 'Antología (Volumen 1)', author: 'Varios Autores', isbn: '1412175275' },
      { id: 2, title: 'Antología (Volumen 2)', author: 'Varios Autores', isbn: '1412175275' }
    ]);
    const primera = await sincronizarCalibre({ rutaLibreria: antes, propietarioId: p });
    // Los dos libros caen en la misma edición: eso es lo que hace el paso 1
    // del resolvedor, y esta prueba se apoya en ello.
    expect(primera.nuevos).toBe(2);
    expect(await db.select().from(edicion)).toHaveLength(1);
    const [original] = await db.select().from(edicion);

    const despues = crearLibreriaFixture([
      { id: 1, title: 'Antología (Volumen 1) revisada', author: 'Varios Autores', isbn: '1412175275' },
      { id: 2, title: 'Antología (Volumen 2)', author: 'Varios Autores', isbn: '1412175275' }
    ]);
    const r = await sincronizarCalibre({ rutaLibreria: despues, propietarioId: p });

    expect(r).toMatchObject({ actualizados: 0, existentes: 2 });
    const [e] = await db.select().from(edicion);
    expect(e.titulo).toBe(original.titulo);
    expect(e.actualizado.getTime()).toBe(original.actualizado.getTime());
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

// El sync recorría los 2056 libros haciendo al menos una consulta por cada uno:
// ~45 s por corrida aunque en Calibre no hubiera cambiado nada. El espejo
// guarda una huella por libro para saltarse los que no cambiaron.
describe('un libro que falla no se lleva la corrida por delante', () => {
  beforeEach(limpiarTablas);

  it('un ISBN que ya tiene OTRA edición no aborta el sync', async () => {
    /*
      Pasó en producción el 06/08/2026. La edición 333 ya tenía el ISBN
      9788448006877; en Calibre se le puso el mismo ISBN al libro de la edición
      1683 —son el mismo libro entrado dos veces— y el UPDATE chocó contra
      `edicion_isbn13_uq`. La excepción salía de `sincronizarCalibre` y **abortaba
      la corrida entera**: los libros que venían después no se procesaban.

      Un catálogo de dos mil libros no puede depender de que los dos mil estén
      impecables. El ISBN en conflicto se deja sin escribir y se cuenta.
    */
    const p = await propietario();
    const dos = crearLibreriaFixture([
      { id: 1, title: 'Pedernal y acero', author: 'Ellen Porath', isbn: '9788448006877' },
      { id: 2, title: 'Dragonlance - Compañeros 05', author: 'Ellen Porath' }
    ]);
    await sincronizarCalibre({ rutaLibreria: dos, propietarioId: p });
    expect(await db.select().from(edicion)).toHaveLength(2);

    // Ahora al segundo se le pone en Calibre el ISBN que ya tiene el primero, y
    // se agrega un tercer libro DESPUÉS para comprobar que se sigue procesando.
    const conChoque = crearLibreriaFixture([
      { id: 1, title: 'Pedernal y acero', author: 'Ellen Porath', isbn: '9788448006877' },
      { id: 2, title: 'Dragonlance - Compañeros 05', author: 'Ellen Porath', isbn: '9788448006877' },
      { id: 3, title: 'Un libro posterior', author: 'Otra persona' }
    ]);

    const resumen = await sincronizarCalibre({ rutaLibreria: conChoque, propietarioId: p });

    // Lo que importa: no lanzó, y el libro de después SÍ entró.
    expect(resumen.leidos).toBe(3);
    expect(resumen.nuevos).toBe(1);
    expect(resumen.conflictos).toBe(1);

    // El ISBN se quedó donde estaba y no se duplicó.
    const ediciones = await db.select().from(edicion);
    expect(ediciones.filter((e) => e.isbn13 === '9788448006877')).toHaveLength(1);
    expect(await db.select().from(ejemplar)).toHaveLength(3);
  });

  it('un libro que revienta por cualquier motivo se cuenta y la corrida sigue', async () => {
    /*
      La red de seguridad general: el choque de ISBN de arriba se atiende por su
      nombre, pero no se puede enumerar todo lo que un catálogo real trae. Lo que
      no puede pasar es que un libro raro impida importar los otros dos mil.
    */
    const p = await propietario();
    const dir = crearLibreriaFixture([
      { id: 1, title: 'Primero', author: 'A' },
      { id: 2, title: 'Explota', author: 'B' },
      { id: 3, title: 'Tercero', author: 'C' }
    ]);

    // Un `leerLibros` que devuelve un libro con formatos imposibles: el `jsonb`
    // de `formatos` no admite una función, así que la inserción falla.
    const leerLibros = ((ruta: string) => {
      const libros = leerLibrosCalibre(ruta);
      return libros.map((l) => l.titulo === 'Explota'
        ? { ...l, formatos: [{ formato: 'EPUB', bytes: 1n as unknown as number }] }
        : l);
    }) as typeof leerLibrosCalibre;

    const resumen = await sincronizarCalibre({ rutaLibreria: dir, propietarioId: p, leerLibros });

    expect(resumen.leidos).toBe(3);
    expect(resumen.fallidos).toBe(1);
    // Los otros dos entraron igual.
    expect(await db.select().from(ejemplar)).toHaveLength(2);
  });
});

describe('borrar en Calibre borra el ebook', () => {
  beforeEach(limpiarTablas);

  it('borra el ejemplar digital que ya no está en Calibre', async () => {
    const p = await propietario();
    const dos = crearLibreriaFixture([
      { id: 1, title: 'Dune', author: 'Frank Herbert' },
      { id: 2, title: 'Rayuela', author: 'Julio Cortázar' }
    ]);
    await sincronizarCalibre({ rutaLibreria: dos, propietarioId: p });
    expect(await db.select().from(ejemplar)).toHaveLength(2);

    // La misma biblioteca sin Rayuela: se borró de Calibre.
    const uno = crearLibreriaFixture([{ id: 1, title: 'Dune', author: 'Frank Herbert' }]);
    const resumen = await sincronizarCalibre({ rutaLibreria: uno, propietarioId: p });

    expect(resumen.borrados).toBe(1);
    const quedan = await db.select().from(ejemplar);
    expect(quedan).toHaveLength(1);
    expect(quedan[0]!.calibreBookId).toBe(1);
  });

  it('la EDICIÓN y las lecturas sobreviven al borrado del ebook', async () => {
    /*
      Se borra el ejemplar —el fichero que ya no está— y no el libro. Una lectura
      cuelga de la EDICIÓN, no del ejemplar, así que «lo terminé en marzo» sigue
      siendo cierto aunque el epub ya no esté en Calibre.
    */
    const p = await propietario();
    const dos = crearLibreriaFixture([
      { id: 1, title: 'Dune', author: 'Frank Herbert' },
      { id: 2, title: 'Rayuela', author: 'Julio Cortázar' }
    ]);
    await sincronizarCalibre({ rutaLibreria: dos, propietarioId: p });

    const [ej] = await db.select().from(ejemplar).where(eq(ejemplar.calibreBookId, 2));
    await db.insert(lectura).values({
      usuarioId: p, edicionId: ej!.edicionId, estado: 'terminado',
      inicio: new Date('2026-03-01T00:00:00Z'), fin: new Date('2026-03-20T00:00:00Z')
    });

    const uno = crearLibreriaFixture([{ id: 1, title: 'Dune', author: 'Frank Herbert' }]);
    await sincronizarCalibre({ rutaLibreria: uno, propietarioId: p });

    expect(await db.select().from(ejemplar)).toHaveLength(1);
    expect(await db.select().from(edicion)).toHaveLength(2);
    expect(await db.select().from(lectura)).toHaveLength(1);
  });

  it('si hay un físico de la misma edición, el físico se queda', async () => {
    const p = await propietario();
    const dos = crearLibreriaFixture([
      { id: 1, title: 'Dune', author: 'Frank Herbert' },
      { id: 2, title: 'Rayuela', author: 'Julio Cortázar' }
    ]);
    await sincronizarCalibre({ rutaLibreria: dos, propietarioId: p });

    // Un físico de Rayuela, en el mismo estante. Borrar el epub de Calibre no
    // hace desaparecer el libro de papel que está en el living.
    const [digital] = await db.select().from(ejemplar).where(eq(ejemplar.calibreBookId, 2));
    await db.insert(ejemplar).values({
      edicionId: digital!.edicionId, propietarioId: p, tipo: 'fisico'
    });

    const uno = crearLibreriaFixture([{ id: 1, title: 'Dune', author: 'Frank Herbert' }]);
    await sincronizarCalibre({ rutaLibreria: uno, propietarioId: p });

    const quedan = await db.select().from(ejemplar);
    expect(quedan).toHaveLength(2);
    expect(quedan.filter((e) => e.tipo === 'fisico')).toHaveLength(1);
    expect(quedan.filter((e) => e.tipo === 'digital')).toHaveLength(1);
    // El que se fue es el digital de Rayuela; el físico de Rayuela sigue.
    expect(quedan.find((e) => e.tipo === 'fisico')!.edicionId).toBe(digital!.edicionId);
  });

  it('un ebook con préstamos se RETIRA en vez de borrarse', async () => {
    // Quién lo tuvo es un hecho de otras personas. `prestamo.ejemplarId` es
    // `restrict`, así que además el motor no dejaría borrarlo.
    const p = await propietario();
    const dos = crearLibreriaFixture([
      { id: 1, title: 'Dune', author: 'Frank Herbert' },
      { id: 2, title: 'Rayuela', author: 'Julio Cortázar' }
    ]);
    await sincronizarCalibre({ rutaLibreria: dos, propietarioId: p });

    const [ej] = await db.select().from(ejemplar).where(eq(ejemplar.calibreBookId, 2));
    await db.insert(prestamo).values({
      ejemplarId: ej!.id, aTexto: 'un amigo',
      desde: new Date('2026-01-01T00:00:00Z'), hasta: new Date('2026-02-01T00:00:00Z')
    });

    const uno = crearLibreriaFixture([{ id: 1, title: 'Dune', author: 'Frank Herbert' }]);
    const resumen = await sincronizarCalibre({ rutaLibreria: uno, propietarioId: p });

    expect(resumen.retirados).toBe(1);
    expect(resumen.borrados).toBe(0);
    const [sigue] = await db.select().from(ejemplar).where(eq(ejemplar.id, ej!.id));
    expect(sigue!.retiradoEn).not.toBeNull();
    expect(await db.select().from(prestamo)).toHaveLength(1);
  });

  it('un ebook prestado AHORA no se toca', async () => {
    // No se le quita de las manos a quien lo tiene: primero se registra la
    // devolución. Es la misma regla que `darDeBajaEjemplar`.
    const p = await propietario();
    const dos = crearLibreriaFixture([
      { id: 1, title: 'Dune', author: 'Frank Herbert' },
      { id: 2, title: 'Rayuela', author: 'Julio Cortázar' }
    ]);
    await sincronizarCalibre({ rutaLibreria: dos, propietarioId: p });

    const [ej] = await db.select().from(ejemplar).where(eq(ejemplar.calibreBookId, 2));
    await db.insert(prestamo).values({
      ejemplarId: ej!.id, aTexto: 'un amigo', desde: new Date('2026-01-01T00:00:00Z')
    });
    await db.update(ejemplar).set({ estado: 'prestado' }).where(eq(ejemplar.id, ej!.id));

    const uno = crearLibreriaFixture([{ id: 1, title: 'Dune', author: 'Frank Herbert' }]);
    const resumen = await sincronizarCalibre({ rutaLibreria: uno, propietarioId: p });

    expect(resumen.bajasOmitidas).toBe(1);
    const [sigue] = await db.select().from(ejemplar).where(eq(ejemplar.id, ej!.id));
    expect(sigue!.retiradoEn).toBeNull();
  });

  it('si la biblioteca encoge a la mitad NO borra nada, y lo dice', async () => {
    /*
      La guarda contra apuntar a OTRA biblioteca de Calibre.
      La de biblioteca vacía ya existe; esta cubre el caso peor: una librería
      distinta y más chica, que no está vacía y borraría casi todo.
    */
    const p = await propietario();
    const cuatro = crearLibreriaFixture([
      { id: 1, title: 'Dune', author: 'Frank Herbert' },
      { id: 2, title: 'Rayuela', author: 'Julio Cortázar' },
      { id: 3, title: 'Solaris', author: 'Stanisław Lem' },
      { id: 4, title: 'Ubik', author: 'Philip K. Dick' }
    ]);
    await sincronizarCalibre({ rutaLibreria: cuatro, propietarioId: p });

    const otra = crearLibreriaFixture([{ id: 9, title: 'Otro libro', author: 'Otra persona' }]);
    const resumen = await sincronizarCalibre({ rutaLibreria: otra, propietarioId: p });

    expect(resumen.borrados).toBe(0);
    expect(resumen.retirados).toBe(0);
    expect(resumen.bajasOmitidas).toBe(4);
    // Los cuatro siguen, más el libro nuevo de la otra biblioteca.
    expect(await db.select().from(ejemplar)).toHaveLength(5);
  });

  it('el ebook borrado se lleva sus tags, y deja los del usuario y el ejemplar físico', async () => {
    const p = await propietario();
    const dos = crearLibreriaFixture([
      { id: 1, title: 'Dune', author: 'Frank Herbert' },
      { id: 2, title: 'Rayuela', author: 'Julio Cortázar', tags: ['Boom latinoamericano'] }
    ]);
    await sincronizarCalibre({ rutaLibreria: dos, propietarioId: p });
    const [digital] = await db.select().from(ejemplar).where(eq(ejemplar.calibreBookId, 2));
    const edicionId = digital!.edicionId;
    await vincularTag(edicionId, 'Regalo de mamá', 'usuario');
    // El mismo libro, además, en papel. Calibre no sabe que existe.
    const [fisico] = await db.insert(ejemplar).values({
      edicionId, propietarioId: p, tipo: 'fisico'
    }).returning();
    // El alta de la primera corrida ya encoló esta edición, y `encolar` hace
    // upsert sobre `edicion_id`: sin borrar la fila, «hay un trabajo» sería
    // cierto aunque la baja no encolara nada, y la aserción del final no diría
    // absolutamente nada.
    await db.delete(trabajoIndexacionSemantica)
      .where(eq(trabajoIndexacionSemantica.edicionId, edicionId));

    const uno = crearLibreriaFixture([{ id: 1, title: 'Dune', author: 'Frank Herbert' }]);
    const resumen = await sincronizarCalibre({ rutaLibreria: uno, propietarioId: p });

    expect(resumen.borrados).toBe(1);
    expect(resumen.tagsBorrados).toBe(1);
    expect(await nombresDeTags(edicionId)).toEqual(['Regalo de mamá']);
    // El papel sigue donde estaba: Calibre no opina sobre los físicos.
    expect(await db.select().from(ejemplar).where(eq(ejemplar.id, fisico!.id))).toHaveLength(1);
    // Y la edición se reindexa: si no, la búsqueda semántica seguiría
    // devolviendo el tag que acaba de irse.
    expect(await db.select().from(trabajoIndexacionSemantica)
      .where(eq(trabajoIndexacionSemantica.edicionId, edicionId))).toHaveLength(1);
  });

  it('con las bajas frenadas por la guarda de encogimiento no toca ningún tag', async () => {
    /*
      El id 1 es a propósito y es la mitad del test: los ids de Calibre empiezan
      en 1 en TODA biblioteca, así que la equivocada colisiona con el catálogo y
      `verdadCalibre` termina diciendo que la edición de Dune no tiene ningún
      tag. Con un id que no colisione (9, pongamos) el mapa sale vacío y este
      test pasa sin haber ejercitado la protección.
    */
    const p = await propietario();
    const cuatro = crearLibreriaFixture([
      { id: 1, title: 'Dune', author: 'Frank Herbert', tags: ['Ciencia ficción'] },
      { id: 2, title: 'Rayuela', author: 'Julio Cortázar' },
      { id: 3, title: 'Solaris', author: 'Stanisław Lem' },
      { id: 4, title: 'Ubik', author: 'Philip K. Dick' }
    ]);
    await sincronizarCalibre({ rutaLibreria: cuatro, propietarioId: p });
    const [ej] = await db.select().from(ejemplar).where(eq(ejemplar.calibreBookId, 1));

    const otra = crearLibreriaFixture([{ id: 1, title: 'Otro libro', author: 'Otra persona' }]);
    const resumen = await sincronizarCalibre({ rutaLibreria: otra, propietarioId: p });

    // Los ausentes son 2, 3 y 4: el 1 «está» en la biblioteca equivocada.
    expect(resumen.bajasOmitidas).toBe(3);
    expect(resumen.tagsBorrados).toBe(0);
    expect(resumen.tagsAgregados).toBe(0);
    expect(await nombresDeTags(ej!.edicionId)).toEqual(['Ciencia ficción']);
  });

  it('una edición con dos libros de Calibre se queda con la unión de sus tags', async () => {
    // El resolvedor funde estos dos en una edición: mismo título normalizado y
    // mismo ISBN. Reconciliar libro a libro los haría turnarse el conjunto.
    const p = await propietario();
    const dir = crearLibreriaFixture([
      {
        id: 1, title: 'Hugo Awards (Volume 1)', author: 'Varios',
        isbn: '9788497596428', tags: ['Antología']
      },
      {
        id: 2, title: 'Hugo Awards (Volume 3)', author: 'Varios',
        isbn: '9788497596428', tags: ['Premiados']
      }
    ]);
    await sincronizarCalibre({ rutaLibreria: dir, propietarioId: p });

    const ejemplares = await db.select().from(ejemplar);
    const ediciones = new Set(ejemplares.map((e) => e.edicionId));
    expect(ediciones.size).toBe(1);
    const edicionId = [...ediciones][0]!;
    expect(await nombresDeTags(edicionId)).toEqual(['Antología', 'Premiados']);

    // Y la segunda corrida no los hace turnarse: ni agrega ni borra.
    const segunda = await sincronizarCalibre({ rutaLibreria: dir, propietarioId: p });
    expect(segunda.tagsAgregados).toBe(0);
    expect(segunda.tagsBorrados).toBe(0);
    expect(await nombresDeTags(edicionId)).toEqual(['Antología', 'Premiados']);

    /*
      Y el orden no cambia nada, que es la otra mitad de la promesa y la que
      permite reconciliar estas ediciones a pesar del guard de metadatos
      compartidos. Los tags cruzados entre los dos libros: cambia la huella de
      ambos —o sea que se procesan de verdad, no se saltean— y la unión sigue
      siendo la misma.
    */
    const cruzado = crearLibreriaFixture([
      {
        id: 1, title: 'Hugo Awards (Volume 1)', author: 'Varios',
        isbn: '9788497596428', tags: ['Premiados']
      },
      {
        id: 2, title: 'Hugo Awards (Volume 3)', author: 'Varios',
        isbn: '9788497596428', tags: ['Antología']
      }
    ]);
    const tercera = await sincronizarCalibre({ rutaLibreria: cruzado, propietarioId: p });
    expect(tercera.tagsAgregados).toBe(0);
    expect(tercera.tagsBorrados).toBe(0);
    expect(await nombresDeTags(edicionId)).toEqual(['Antología', 'Premiados']);
  });

  it('tras un borrado de tag, la corrida siguiente no vuelve a moverlo', async () => {
    // El sync es idempotente, y los tags no son la excepción. El guard de
    // ediciones compartidas existe por un bug de «41 actualizados por corrida,
    // para siempre»: una reconciliación que oscilara lo recrearía.
    const p = await propietario();
    const conDos = crearLibreriaFixture([
      { id: 1, title: 'Dune', author: 'Frank Herbert', tags: ['Arrakis', 'Especia'] }
    ]);
    await sincronizarCalibre({ rutaLibreria: conDos, propietarioId: p });
    const [ej] = await db.select().from(ejemplar).where(eq(ejemplar.calibreBookId, 1));

    const conUno = crearLibreriaFixture([
      { id: 1, title: 'Dune', author: 'Frank Herbert', tags: ['Arrakis'] }
    ]);
    const primera = await sincronizarCalibre({ rutaLibreria: conUno, propietarioId: p });
    expect(primera.tagsBorrados).toBe(1);

    const segunda = await sincronizarCalibre({ rutaLibreria: conUno, propietarioId: p });
    expect(segunda.tagsAgregados).toBe(0);
    expect(segunda.tagsBorrados).toBe(0);
    expect(await nombresDeTags(ej!.edicionId)).toEqual(['Arrakis']);
  });

  it('borrar y volver a agregar en Calibre lo da de alta otra vez', async () => {
    // La huella del espejo se borra con el ejemplar: si no, el libro volvería a
    // Calibre y el sync lo omitiría por «ya absorbido» sin crear nada.
    const p = await propietario();
    const dos = crearLibreriaFixture([
      { id: 1, title: 'Dune', author: 'Frank Herbert' },
      { id: 2, title: 'Rayuela', author: 'Julio Cortázar' }
    ]);
    await sincronizarCalibre({ rutaLibreria: dos, propietarioId: p });

    const uno = crearLibreriaFixture([{ id: 1, title: 'Dune', author: 'Frank Herbert' }]);
    await sincronizarCalibre({ rutaLibreria: uno, propietarioId: p });
    expect(await db.select().from(ejemplar)).toHaveLength(1);

    const otraVez = crearLibreriaFixture([
      { id: 1, title: 'Dune', author: 'Frank Herbert' },
      { id: 2, title: 'Rayuela', author: 'Julio Cortázar' }
    ]);
    await sincronizarCalibre({ rutaLibreria: otraVez, propietarioId: p });
    expect(await db.select().from(ejemplar)).toHaveLength(2);
  });
});

describe('espejo de Calibre', () => {
  beforeEach(limpiarTablas);

  it('omite los libros que no cambiaron desde la corrida anterior', async () => {
    const p = await propietario();
    const dir = crearLibreriaFixture([
      { id: 1, title: 'Dune', author: 'Frank Herbert' },
      { id: 2, title: 'Rayuela', author: 'Julio Cortázar' }
    ]);
    const primera = await sincronizarCalibre({ rutaLibreria: dir, propietarioId: p });
    expect(primera).toMatchObject({ nuevos: 2, omitidos: 0 });

    const segunda = await sincronizarCalibre({ rutaLibreria: dir, propietarioId: p });
    expect(segunda).toMatchObject({ leidos: 2, existentes: 2, omitidos: 2, actualizados: 0 });
  });

  it('no omite un libro cuyo metadato cambió en Calibre', async () => {
    const p = await propietario();
    await sincronizarCalibre({
      rutaLibreria: crearLibreriaFixture([{ id: 1, title: 'Dune', author: 'Frank Herbert' }]),
      propietarioId: p
    });

    const r = await sincronizarCalibre({
      rutaLibreria: crearLibreriaFixture([
        { id: 1, title: 'Dune', author: 'Frank Herbert', publisher: 'Debolsillo' }
      ]),
      propietarioId: p
    });

    expect(r).toMatchObject({ actualizados: 1, omitidos: 0 });
    const [e] = await db.select().from(edicion);
    expect(e.editorial).toBe('Debolsillo');
  });

  // La huella dice "este libro de Calibre ya se absorbió". Si el ejemplar
  // desaparece por otro camino, esa afirmación deja de ser cierta y el libro
  // se perdería del catálogo para siempre, en silencio.
  it('vuelve a dar de alta un ejemplar que desapareció, aunque Calibre no haya cambiado', async () => {
    const p = await propietario();
    const dir = crearLibreriaFixture([{ id: 1, title: 'Dune', author: 'Frank Herbert' }]);
    await sincronizarCalibre({ rutaLibreria: dir, propietarioId: p });
    await db.delete(ejemplar);

    const r = await sincronizarCalibre({ rutaLibreria: dir, propietarioId: p });

    expect(r).toMatchObject({ nuevos: 1, omitidos: 0 });
    expect(await db.select().from(ejemplar)).toHaveLength(1);
  });

});
