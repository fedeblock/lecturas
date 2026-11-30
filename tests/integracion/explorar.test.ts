import { describe, it, expect, beforeEach } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '../../src/lib/server/db';
import {
  localizacion, usuario, ejemplar, sitio, tag, edicionTag, obra, edicion, autor, obraAutor
} from '../../src/lib/server/db/schema';
import { normalizarTitulo, normalizarAutor } from '../../src/lib/server/catalogo/normalizar';
import { resolver, altaLibro, type LibroEntrante } from '../../src/lib/server/catalogo/resolver';
import {
  inicialesDeTitulo, inicialesDeAutor, autoresPorInicial, etiquetasPorFrecuencia,
  aniosPorDecada, idiomasPorFrecuencia, localizacionesConSitios,
  edicionesFiltradas, contarFiltradas, ejemplaresFiltrados, contarEjemplaresFiltrados,
  unaAlAzar, acotar, type CampoFiltro, type Filtro
} from '../../src/lib/server/explorar/consultas';
import { FACETAS, faceta } from '../../src/lib/server/explorar/facetas';
import { pantallaExplorar } from '../../src/lib/server/explorar/pantalla';

import { limpiarTablas } from '../ayudas/db';

/** Azúcar para el caso de un solo filtro, que es la mayoría de las pruebas. */
const uno = (campo: CampoFiltro, valor: string): Filtro[] => [{ campo, valor }];

async function sembrar(libro: LibroEntrante) {
  return altaLibro(libro, await resolver(libro));
}

async function etiquetar(edicionId: number, nombres: string[]) {
  for (const nombre of nombres) {
    const [t] = await db.insert(tag).values({ nombre })
      .onConflictDoUpdate({ target: tag.nombre, set: { nombre } }).returning();
    await db.insert(edicionTag).values({ edicionId, tagId: t.id }).onConflictDoNothing();
  }
}

async function biblioteca() {
  const [casa] = await db.insert(localizacion).values({ nombre: 'Casa' }).returning();
  const [u] = await db.insert(usuario).values({
    nombre: 'Fede', email: 'f@e.com', hashPassword: 'x', localizacionId: casa.id
  }).returning();

  const cien = await sembrar({
    titulo: 'Cien años de soledad', autores: ['Gabriel García Márquez'],
    idioma: 'spa', editorial: 'Sudamericana', anio: 1967, fuente: 'csv'
  });
  const rayuela = await sembrar({
    titulo: 'Rayuela', autores: ['Julio Cortázar'],
    idioma: 'spa', editorial: 'Sudamericana', anio: 1963, fuente: 'csv'
  });
  const dune = await sembrar({
    titulo: 'Dune', autores: ['Frank Herbert'],
    idioma: 'eng', editorial: 'Chilton', anio: 1965, fuente: 'calibre'
  });
  // Empieza con tilde: `titulo_norm` la pliega, así que va en la U, no en un
  // cajón propio.
  const ultimos = await sembrar({
    titulo: 'Últimos testigos', autores: ['Svetlana Alexievich'],
    idioma: 'spa', anio: 1985, fuente: 'csv'
  });
  // Empieza con cifra: va al cajón '#'.
  await sembrar({
    titulo: '1984', autores: ['George Orwell'], idioma: 'spa', anio: 1949, fuente: 'csv'
  });

  await etiquetar(cien!.edicionId, ['Novela', 'Realismo mágico']);
  await etiquetar(rayuela!.edicionId, ['Novela']);
  await etiquetar(dune!.edicionId, ['Ciencia ficción']);

  await db.insert(ejemplar).values({
    edicionId: cien!.edicionId, propietarioId: u.id, tipo: 'fisico'
  });

  return { u, cien, rayuela, dune, ultimos };
}

describe('índices de Explorar', () => {
  beforeEach(limpiarTablas);

  it('agrupa los títulos por inicial, plegando acentos', async () => {
    await biblioteca();
    const i = await inicialesDeTitulo();
    const porValor = Object.fromEntries(i.map((e) => [e.valor, e.conteo]));
    expect(porValor['c']).toBe(1);   // Cien años
    expect(porValor['u']).toBe(1);   // Últimos testigos, plegada a la U
    expect(porValor['#']).toBe(1);   // 1984
  });

  it('pone el cajón «#» al final de la fila de letras, no al principio', async () => {
    // '#' vale menos que 'a' en ASCII, así que un `order by` ingenuo lo pone
    // primero — y como la ruta abre en la primera inicial con contenido, el
    // índice de autores arrancaba en un cajón con un solo nombre japonés en
    // vez de en la A.
    await biblioteca();
    const t = await inicialesDeTitulo();
    expect(t[0].valor).toBe('c');
    expect(t.at(-1)!.valor).toBe('#');
  });

  it('archiva por la primera palabra significativa, no por el artículo', async () => {
    // `titulo_norm` sale de `normalizarTitulo`, que ya descarta el artículo
    // inicial en los cinco idiomas de la biblioteca (normalizar.ts:36). Como
    // el índice se construye sobre esa columna, hereda gratis la convención de
    // biblioteca: «El nombre del viento» se archiva en la N.
    await biblioteca();
    await sembrar({ titulo: 'El nombre del viento', autores: ['P R'], idioma: 'spa', fuente: 'csv' });
    await sembrar({ titulo: 'The Left Hand of Darkness', autores: ['U L'], idioma: 'eng', fuente: 'csv' });
    const porValor = Object.fromEntries((await inicialesDeTitulo()).map((e) => [e.valor, e.conteo]));
    expect(porValor['n']).toBe(1);
    expect(porValor['l']).toBe(1);
    expect(porValor['e']).toBeUndefined();
    expect(porValor['t']).toBeUndefined();
  });

  it('agrupa los autores por la inicial del nombre tal como se muestra', async () => {
    await biblioteca();
    const porValor = Object.fromEntries((await inicialesDeAutor()).map((e) => [e.valor, e.conteo]));
    // Julio Cortázar va en la J, no en la C: están guardados nombre primero.
    expect(porValor['j']).toBe(1);
    expect(porValor['g']).toBe(2);   // Gabriel García Márquez y George Orwell
    expect(porValor['f']).toBe(1);   // Frank Herbert
  });

  it('lista los autores de una inicial con su cantidad de libros', async () => {
    await biblioteca();
    const a = await autoresPorInicial('j');
    expect(a).toHaveLength(1);
    expect(a[0].etiqueta).toBe('Julio Cortázar');
    expect(a[0].conteo).toBe(1);
  });

  it('ordena las etiquetas por cantidad, no alfabéticamente', async () => {
    await biblioteca();
    const e = await etiquetasPorFrecuencia();
    expect(e[0].etiqueta).toBe('Novela');
    expect(e[0].conteo).toBe(2);
  });

  it('devuelve un año por entrada, con su década, y omite las ediciones sin año', async () => {
    await biblioteca();
    await sembrar({ titulo: 'Sin año', autores: ['X X'], idioma: 'spa', fuente: 'csv' });
    const d = await aniosPorDecada();

    // Una entrada por AÑO: la década es solo el encabezado con el que la
    // plantilla las agrupa, porque /explorar/anio/1967 filtra por año exacto.
    expect(d.map((x) => x.valor)).toEqual(['1985', '1967', '1965', '1963', '1949']);
    expect(d.filter((x) => x.grupo === 'Años 1960')).toHaveLength(3);
    expect(d.find((x) => x.valor === '1949')?.grupo).toBe('Años 1940');
    expect(d.every((x) => x.conteo === 1)).toBe(true);

    // La edición sin año no aparece en ninguna década.
    expect(d.reduce((n, x) => n + x.conteo, 0)).toBe(5);
  });

  it('cuenta los idiomas', async () => {
    await biblioteca();
    const i = await idiomasPorFrecuencia();
    expect(i[0]).toMatchObject({ valor: 'spa', conteo: 4 });
    expect(i.find((x) => x.valor === 'eng')?.conteo).toBe(1);
  });
});

describe('resultados de Explorar', () => {
  beforeEach(limpiarTablas);

  it('devuelve las ediciones de un autor por su id', async () => {
    await biblioteca();
    const [cortazar] = await autoresPorInicial('j');
    const r = await edicionesFiltradas(uno('autor', cortazar.valor));
    expect(r.map((x) => x.titulo)).toEqual(['Rayuela']);
    // La forma es la misma que devuelve `buscarTexto`, para que la tarjeta de
    // resultado sea una sola en toda la aplicación.
    expect(r[0]).toHaveProperty('tienePortada');
    expect(r[0]).toHaveProperty('tieneFisico');
  });

  it('devuelve las ediciones de una etiqueta', async () => {
    await biblioteca();
    const [novela] = await etiquetasPorFrecuencia();
    const r = await edicionesFiltradas(uno('etiqueta', novela.valor));
    expect(r.map((x) => x.titulo).sort()).toEqual(['Cien años de soledad', 'Rayuela']);
  });

  it('devuelve las ediciones de un año, una editorial y un idioma', async () => {
    await biblioteca();
    expect((await edicionesFiltradas(uno('anio', '1967'))).map((x) => x.titulo))
      .toEqual(['Cien años de soledad']);
    expect(await edicionesFiltradas(uno('editorial', 'Sudamericana'))).toHaveLength(2);
    expect((await edicionesFiltradas(uno('idioma', 'eng'))).map((x) => x.titulo)).toEqual(['Dune']);
  });

  it('devuelve las ediciones de una inicial de título', async () => {
    await biblioteca();
    expect((await edicionesFiltradas(uno('inicialTitulo', 'u'))).map((x) => x.titulo))
      .toEqual(['Últimos testigos']);
    expect((await edicionesFiltradas(uno('inicialTitulo', '#'))).map((x) => x.titulo))
      .toEqual(['1984']);
  });

  it('cuenta el total aparte del límite, para poder paginar', async () => {
    await biblioteca();
    expect(await contarFiltradas(uno('editorial', 'Sudamericana'))).toBe(2);
    expect(await edicionesFiltradas(uno('editorial', 'Sudamericana'), { limite: 1 }))
      .toHaveLength(1);
  });

  it('acota límite y desplazamiento fuera de rango en vez de fallar', async () => {
    // Los dos llegan de un query string: un negativo o un NaN no puede
    // convertirse en un LIMIT inválido para Postgres.
    expect(acotar({ limite: -1 }).limite).toBeGreaterThan(0);
    expect(acotar({ limite: Number.NaN }).limite).toBeGreaterThan(0);
    expect(acotar({ desplazamiento: -5 }).desplazamiento).toBe(0);
    expect(acotar({ limite: 99999 }).limite).toBeLessThanOrEqual(200);
  });

  it('devuelve vacío, sin error, para un valor que no existe', async () => {
    await biblioteca();
    expect(await edicionesFiltradas(uno('etiqueta', '999999'))).toEqual([]);
    expect(await edicionesFiltradas(uno('anio', 'no-es-un-año'))).toEqual([]);
    expect(await edicionesFiltradas(uno('editorial', "'; drop table edicion; --"))).toEqual([]);
  });
});

describe('filtros que se suman', () => {
  beforeEach(limpiarTablas);

  it('combina dos facetas con AND, no con OR', async () => {
    await biblioteca();
    // Sudamericana tiene dos (Cien años, Rayuela); de esos, uno es de 1967.
    const r = await edicionesFiltradas([
      { campo: 'editorial', valor: 'Sudamericana' },
      { campo: 'anio', valor: '1967' }
    ]);
    expect(r.map((x) => x.titulo)).toEqual(['Cien años de soledad']);
    expect(await contarFiltradas([
      { campo: 'editorial', valor: 'Sudamericana' },
      { campo: 'anio', valor: '1967' }
    ])).toBe(1);
  });

  it('sin filtros devuelve el catálogo entero, no vacío', async () => {
    await biblioteca();
    // `dondeDe([])` tiene que ser `true`: con `false` la pantalla de Explorar
    // sin nada elegido no mostraría un solo libro.
    expect(await contarFiltradas([])).toBe(5);
  });

  it('una combinación imposible devuelve vacío, no todo el catálogo', async () => {
    await biblioteca();
    expect(await contarFiltradas([
      { campo: 'idioma', valor: 'eng' },
      { campo: 'editorial', valor: 'Sudamericana' }
    ])).toBe(0);
  });

  it('un filtro ilegible vacía el resultado en vez de ampliarlo', async () => {
    await biblioteca();
    // Es la parte que importa: si `dondeDe` DESCARTARA la condición ilegible en
    // vez de convertirla en `false`, una URL retocada a mano («?anio=abc»)
    // mostraría MÁS libros que la buena, que es el peor resultado posible.
    expect(await contarFiltradas([{ campo: 'anio', valor: 'abc' }])).toBe(0);
    expect(await contarFiltradas([
      { campo: 'idioma', valor: 'spa' },
      { campo: 'etiqueta', valor: 'no-es-un-id' }
    ])).toBe(0);
  });

  it('las cifras del índice se cuentan contra los OTROS filtros', async () => {
    await biblioteca();
    // Novela son dos libros en total, los dos en español. Con el filtro de
    // inglés puesto, la etiqueta «Novela» no tiene que aparecer en el índice
    // —cero libros— y «Ciencia ficción» tiene que quedar en uno.
    const e = await etiquetasPorFrecuencia([{ campo: 'idioma', valor: 'eng' }]);
    const porNombre = Object.fromEntries(e.map((x) => [x.etiqueta, x.conteo]));
    expect(porNombre['Ciencia ficción']).toBe(1);
    // Nada de lo que se ve en el índice devuelve una lista vacía: las entradas
    // en cero no se emiten.
    expect(porNombre['Novela']).toBeUndefined();
    expect(porNombre['Realismo mágico']).toBeUndefined();
  });

  it('los años, los idiomas y los autores del índice también respetan los filtros', async () => {
    await biblioteca();
    const anios = await aniosPorDecada([{ campo: 'idioma', valor: 'eng' }]);
    expect(anios.map((x) => x.valor)).toEqual(['1965']);   // solo Dune

    const idiomas = await idiomasPorFrecuencia([{ campo: 'editorial', valor: 'Sudamericana' }]);
    expect(idiomas.map((x) => x.valor)).toEqual(['spa']);

    // Cortázar no publicó en inglés en esta biblioteca: su letra desaparece.
    const letras = await inicialesDeAutor([{ campo: 'idioma', valor: 'eng' }]);
    expect(letras.map((x) => x.valor)).toEqual(['f']);     // Frank Herbert

    const autores = await autoresPorInicial('j', [{ campo: 'idioma', valor: 'eng' }]);
    expect(autores).toEqual([]);
  });

  it('las iniciales de título se cuentan contra los filtros puestos', async () => {
    await biblioteca();
    const i = await inicialesDeTitulo([{ campo: 'idioma', valor: 'eng' }]);
    expect(i.map((x) => x.valor)).toEqual(['d']);          // Dune
  });

  it('«Al azar» sortea DENTRO de los filtros, no en el catálogo entero', async () => {
    const { dune } = await biblioteca();
    // Con un solo libro posible el azar es determinista, que es lo que hace la
    // prueba útil: si ignorara los filtros, saldría cualquiera de los cinco.
    for (let n = 0; n < 5; n++) {
      expect(await unaAlAzar([{ campo: 'idioma', valor: 'eng' }])).toBe(dune!.obraId);
    }
  });

  it('«Al azar» devuelve null si no quedó ningún libro', async () => {
    await biblioteca();
    expect(await unaAlAzar([
      { campo: 'idioma', valor: 'eng' },
      { campo: 'editorial', valor: 'Sudamericana' }
    ])).toBeNull();
  });
});

describe('varios valores en la misma faceta', () => {
  beforeEach(limpiarTablas);

  it('dos valores de la MISMA faceta van en OR', async () => {
    // «De este autor O de aquel». En AND serían solo los coescritos, que en esta
    // biblioteca son cero y en cualquier otra son la excepción.
    await biblioteca();
    const r = await edicionesFiltradas([
      { campo: 'idioma', valor: 'spa' },
      { campo: 'idioma', valor: 'eng' }
    ]);
    expect(r).toHaveLength(5);   // el catálogo entero
  });

  it('para año el AND sería SIEMPRE vacío: por eso es OR', async () => {
    // Es lo que cierra la discusión: una edición tiene UN año. Si dos años se
    // combinaran en AND, «1967 y 1963» no podría devolver nada nunca.
    await biblioteca();
    const r = await edicionesFiltradas([
      { campo: 'anio', valor: '1967' },
      { campo: 'anio', valor: '1963' }
    ]);
    expect(r.map((x) => x.titulo).sort()).toEqual(['Cien años de soledad', 'Rayuela']);
  });

  it('OR dentro de la faceta y AND entre facetas, a la vez', async () => {
    await biblioteca();
    // (1967 o 1965) y en español  →  solo Cien años; Dune es de 1965 pero en inglés.
    const r = await edicionesFiltradas([
      { campo: 'anio', valor: '1967' },
      { campo: 'anio', valor: '1965' },
      { campo: 'idioma', valor: 'spa' }
    ]);
    expect(r.map((x) => x.titulo)).toEqual(['Cien años de soledad']);
  });

  it('tres etiquetas traen los libros de cualquiera de las tres', async () => {
    await biblioteca();
    const porNombre = Object.fromEntries(
      (await etiquetasPorFrecuencia()).map((e) => [e.etiqueta, e.valor])
    );
    const r = await edicionesFiltradas([
      { campo: 'etiqueta', valor: porNombre['Novela'] },
      { campo: 'etiqueta', valor: porNombre['Ciencia ficción'] }
    ]);
    // Novela son dos (Cien años, Rayuela) y Ciencia ficción uno (Dune).
    expect(r.map((x) => x.titulo).sort())
      .toEqual(['Cien años de soledad', 'Dune', 'Rayuela']);
  });

  it('un valor ilegible dentro de un OR no se lleva puesto el grupo', async () => {
    // Dentro de un OR, `false` es neutro: los demás valores del mismo campo
    // siguen valiendo. Descartar la condición ilegible en cambio AMPLIARÍA el
    // grupo, y convertir el grupo entero en `false` perdería los buenos.
    await biblioteca();
    const r = await edicionesFiltradas([
      { campo: 'anio', valor: '1967' },
      { campo: 'anio', valor: 'no-es-un-año' }
    ]);
    expect(r.map((x) => x.titulo)).toEqual(['Cien años de soledad']);
  });

  it('el conteo respeta el OR de las otras facetas', async () => {
    await biblioteca();
    // Con (1967 o 1963) puesto, el índice de idiomas ve solo esos dos libros, los
    // dos en español.
    const idiomas = await idiomasPorFrecuencia([
      { campo: 'anio', valor: '1967' },
      { campo: 'anio', valor: '1963' }
    ]);
    expect(idiomas).toEqual([{ valor: 'spa', etiqueta: 'spa', conteo: 2 }]);
  });
});

describe('el índice se pagina', () => {
  beforeEach(limpiarTablas);

  it('deja llegar más allá de la primera página de etiquetas', async () => {
    // El catálogo real tiene miles de etiquetas distintas y la J sola tiene 251
    // autores, así que un índice topado en 100 dejaba 1133 etiquetas
    // inalcanzables desde Explorar. La semilla de las otras pruebas tiene dos
    // etiquetas y no podía ver el defecto: acá hacen falta más de 100.
    const { cien } = await biblioteca();
    await etiquetar(cien!.edicionId, Array.from({ length: 130 }, (_, n) =>
      `Tema ${String(n).padStart(3, '0')}`));

    const primera = await etiquetasPorFrecuencia([], { limite: 100, desplazamiento: 0 });
    expect(primera).toHaveLength(100);

    const segunda = await etiquetasPorFrecuencia([], { limite: 100, desplazamiento: 100 });
    // 130 nuevas más las 3 de la semilla.
    expect(segunda).toHaveLength(33);

    // Y no repite: la segunda página son etiquetas que la primera no trajo.
    const nombres = new Set(primera.map((e) => e.etiqueta));
    expect(segunda.every((e) => !nombres.has(e.etiqueta))).toBe(true);
  });

  it('deja llegar más allá de la primera página de autores de una letra', async () => {
    await biblioteca();

    // Se insertan a mano y no con `sembrar`: el resolvedor de ediciones junta
    // títulos parecidos —«Libro de prueba 1» y «Libro de prueba 2» son la misma
    // obra para él, y con razón—, así que crear 120 libros distintos por su vía
    // dejaba un solo autor. Acá lo que se prueba es la paginación del índice,
    // no el resolvedor.
    for (let n = 0; n < 120; n++) {
      const titulo = `Zeta ${n} ${'abcdefghij'[n % 10]}${n}`;
      const [o] = await db.insert(obra).values({
        tituloCanonico: titulo, tituloNorm: normalizarTitulo(titulo)
      }).returning();
      await db.insert(edicion).values({
        obraId: o.id, titulo, tituloNorm: normalizarTitulo(titulo), idioma: 'spa'
      });
      const nombre = `Zoe Autora${String(n).padStart(3, '0')}`;
      const [a] = await db.insert(autor).values({
        nombre, nombreNorm: normalizarAutor(nombre)
      }).returning();
      await db.insert(obraAutor).values({ obraId: o.id, autorId: a.id });
    }

    const primera = await autoresPorInicial('z', [], { limite: 100, desplazamiento: 0 });
    expect(primera).toHaveLength(100);
    const segunda = await autoresPorInicial('z', [], { limite: 100, desplazamiento: 100 });
    expect(segunda).toHaveLength(20);

    // Y no se repiten entre páginas: el orden es estable.
    const vistos = new Set(primera.map((e) => e.valor));
    expect(segunda.every((e) => !vistos.has(e.valor))).toBe(true);
  });
});

describe('registro de facetas', () => {
  beforeEach(limpiarTablas);

  it('expone las ocho facetas', () => {
    expect(FACETAS.map((f) => f.clave))
      .toEqual(['titulo', 'autor', 'etiqueta', 'editorial', 'anio', 'idioma', 'localizacion', 'formato']);
  });

  it('resuelve una clave conocida y rechaza una desconocida', () => {
    expect(faceta('autor')?.rotulo).toBe('Por autor');
    expect(faceta('inventada')).toBeNull();
    // Con un objeto indexado en vez de un find, esto devolvería el prototipo.
    expect(faceta('__proto__')).toBeNull();
    expect(faceta('constructor')).toBeNull();
  });

  it('cuenta el total de cada faceta para el hub', async () => {
    await biblioteca();
    expect(await faceta('autor')!.total()).toBe(5);
    expect(await faceta('idioma')!.total()).toBe(2);
    expect(await faceta('etiqueta')!.total()).toBe(3);
    expect(await faceta('titulo')!.total()).toBe(5);
    expect(await faceta('editorial')!.total()).toBe(2);
    expect(await faceta('anio')!.total()).toBe(5);
  });

  it('nombreDe devuelve el nombre legible de un valor', async () => {
    await biblioteca();
    const [cortazar] = await autoresPorInicial('j');
    expect(await faceta('autor')!.nombreDe(cortazar.valor)).toBe('Julio Cortázar');
    expect(await faceta('anio')!.nombreDe('1967')).toBe('1967');
    expect(await faceta('idioma')!.nombreDe('spa')).toBe('spa');
    expect(await faceta('editorial')!.nombreDe('Sudamericana')).toBe('Sudamericana');
  });

  it('nombreDe devuelve null para un valor inexistente, para poder dar 404', async () => {
    await biblioteca();
    // Sin esto, /explorar/autor/99999 respondería con una lista vacía y un
    // título en blanco en vez de decir que no existe.
    expect(await faceta('autor')!.nombreDe('99999')).toBeNull();
    expect(await faceta('autor')!.nombreDe('no-es-un-id')).toBeNull();
    expect(await faceta('etiqueta')!.nombreDe('99999')).toBeNull();
    expect(await faceta('editorial')!.nombreDe('No Existe Ediciones')).toBeNull();
    expect(await faceta('anio')!.nombreDe('1234')).toBeNull();
    expect(await faceta('idioma')!.nombreDe('zzz')).toBeNull();
  });

  it('el índice de una faceta por inicial necesita la inicial', async () => {
    await biblioteca();
    expect(await faceta('autor')!.indice({ inicial: 'j' })).toHaveLength(1);
    // Sin inicial no hay nada que listar: la ruta siempre pasa una.
    expect(await faceta('autor')!.indice({})).toEqual([]);
  });
});

describe('los índices de año e idioma se paginan', () => {
  beforeEach(limpiarTablas);

  /**
   * El defecto: `aniosPorDecada` no tenía LIMIT ni OFFSET, así que devolvía SIEMPRE
   * todos los años del catálogo. `pantallaExplorar` recortaba a 100 después, con lo
   * cual los años que sobraban —18 en la base real, de 118— no tenían enlace en
   * ninguna parte, y `hayMasEntradas` quedaba en true para siempre: el «Más →» se
   * dibujaba, se podía apretar, y devolvía los mismos 100 años.
   *
   * Se siembra por encima del límite a propósito. Con las 5 ediciones de
   * `biblioteca()` esto no se puede ver, que es justo por qué no se vio.
   */
  async function muchosAnios(cuantos: number) {
    const [o] = await db.insert(obra).values({
      tituloCanonico: 'Anuario', tituloNorm: 'anuario'
    }).returning();
    for (let i = 0; i < cuantos; i++) {
      await db.insert(edicion).values({
        obraId: o.id,
        titulo: `Anuario ${1900 + i}`,
        tituloNorm: normalizarTitulo(`Anuario ${1900 + i}`),
        idioma: 'spa',
        anio: 1900 + i
      });
    }
  }

  it('aniosPorDecada respeta límite y desplazamiento', async () => {
    await muchosAnios(105);

    const primera = await aniosPorDecada([], { limite: 100, desplazamiento: 0 });
    expect(primera).toHaveLength(100);

    const segunda = await aniosPorDecada([], { limite: 100, desplazamiento: 100 });
    expect(segunda).toHaveLength(5);

    // La segunda página trae años DISTINTOS: es lo que fallaba —sin OFFSET, «Más →»
    // devolvía otra vez los mismos.
    const enPrimera = new Set(primera.map((e) => e.valor));
    expect(segunda.every((e) => !enPrimera.has(e.valor))).toBe(true);

    // Y entre las dos está el catálogo completo, sin agujeros: los años de 1900 a
    // 2004. Sin el arreglo, los 5 más viejos no aparecían en ninguna página.
    const todos = [...primera, ...segunda].map((e) => Number(e.valor)).sort((a, b) => a - b);
    expect(todos).toHaveLength(105);
    expect(todos[0]).toBe(1900);
    expect(todos.at(-1)).toBe(2004);
  });

  it('la faceta «anio» le pasa la paginación a la consulta', async () => {
    // Acá vivía el defecto de verdad: la consulta podía estar paginada y la faceta
    // llamaba `aniosPorDecada(o.filtros ?? [])`, tirando el límite a la basura.
    await muchosAnios(105);
    const f = faceta('anio')!;

    expect(await f.indice({ limite: 7, desplazamiento: 0 })).toHaveLength(7);

    const pagina2 = await f.indice({ limite: 7, desplazamiento: 7 });
    const pagina1 = await f.indice({ limite: 7, desplazamiento: 0 });
    expect(pagina2.map((e) => e.valor)).not.toEqual(pagina1.map((e) => e.valor));
  });

  it('la faceta «idioma» también, aunque hoy sobre sitio', async () => {
    // Con 7 idiomas nunca se llega al recorte, así que el defecto era invisible. Se
    // fija igual: la próxima faceta se escribe copiando una de estas dos.
    await biblioteca();
    const f = faceta('idioma')!;
    const todos = await f.indice({});
    expect(todos.length).toBeGreaterThan(1);
    expect(await f.indice({ limite: 1, desplazamiento: 0 })).toHaveLength(1);

    const [primero] = await f.indice({ limite: 1, desplazamiento: 0 });
    const [segundo] = await f.indice({ limite: 1, desplazamiento: 1 });
    expect(segundo.valor).not.toBe(primero.valor);
  });
});

describe('los nombres de varios valores se resuelven en lote', () => {
  beforeEach(limpiarTablas);

  it('«título» devuelve todas las letras con UNA sola agregación', async () => {
    // `nombreDe` de esta faceta corre un `GROUP BY` sobre `edicion` entera para
    // devolver una letra, y `filtrosDeQuery` lo llamaba una vez por valor de la URL,
    // en serie: `?titulo=a&titulo=b&…` eran tantas agregaciones de tabla completa
    // como valores trajera. `nombresDe` las junta en una.
    await biblioteca();
    const f = faceta('titulo')!;
    expect(f.nombresDe).toBeDefined();

    const nombres = await f.nombresDe!(['c', 'r', 'd']);
    expect(nombres).toEqual(['C', 'R', 'D']);
  });

  it('respeta el orden pedido y devuelve null para lo que no existe', async () => {
    // El orden importa: `filtrosDeQuery` empareja por índice con los valores que
    // pidió, y un null es un 404. Si el lote reordenara, el sello de una faceta
    // llevaría el nombre de otra.
    await biblioteca();
    const f = faceta('titulo')!;

    expect(await f.nombresDe!(['d', 'q', 'c'])).toEqual(['D', null, 'C']);
    expect(await f.nombresDe!([])).toEqual([]);
  });

  it('coincide con lo que devolvería uno por uno', async () => {
    await biblioteca();
    const f = faceta('titulo')!;
    const valores = ['c', 'r', 'd', 'u', '#', 'z'];

    const enLote = await f.nombresDe!(valores);
    const unoAUno = await Promise.all(valores.map((v) => f.nombreDe(v)));
    expect(enLote).toEqual(unoAUno);
  });
});

describe('ordenar los resultados por lo último que entró', () => {
  beforeEach(limpiarTablas);

  /**
   * «Recientes» no es un valor de faceta como un autor o una etiqueta: es un ORDEN.
   * Por eso no entra en `FACETAS` sino que acompaña a cualquiera de ellas — se puede
   * ver «Filosofía» ordenada por lo último que llegó.
   *
   * La fecha es la del EJEMPLAR y no la de la edición: lo que llega a una biblioteca
   * es una copia. Escanear el segundo tomo de algo que ya estaba lo sube.
   */
  async function conFechas() {
    const [casa] = await db.insert(localizacion).values({ nombre: 'Casa' }).returning();
    const [u] = await db.insert(usuario).values({
      nombre: 'Fede', email: 'f@e.com', hashPassword: 'x', localizacionId: casa.id
    }).returning();

    const [o] = await db.insert(obra).values({
      tituloCanonico: 'Coleccion', tituloNorm: 'coleccion'
    }).returning();

    // A, B y C alfabéticamente; C, A, B por antigüedad de su copia.
    const titulos = [
      { titulo: 'Alfa', dias: 10 },
      { titulo: 'Beta', dias: 30 },
      { titulo: 'Ceta', dias: 1 }
    ];
    for (const { titulo, dias } of titulos) {
      const [ed] = await db.insert(edicion).values({
        obraId: o.id, titulo, tituloNorm: normalizarTitulo(titulo), idioma: 'spa'
      }).returning();
      await db.insert(ejemplar).values({
        edicionId: ed.id, propietarioId: u.id, tipo: 'fisico',
        creado: new Date(Date.now() - dias * 86400000)
      });
    }
  }

  it('por defecto es alfabético, como antes', async () => {
    await conFechas();
    const libros = await edicionesFiltradas([]);
    expect(libros.map((l) => l.titulo)).toEqual(['Alfa', 'Beta', 'Ceta']);
  });

  it('«recientes» pone primero la copia que entró última', async () => {
    await conFechas();
    const libros = await edicionesFiltradas([], {}, 'recientes');
    expect(libros.map((l) => l.titulo)).toEqual(['Ceta', 'Alfa', 'Beta']);
  });

  it('una copia nueva de un libro viejo lo sube', async () => {
    // Es la consecuencia de ordenar por el ejemplar y no por la edición, y es la
    // correcta: lo que se acaba de agregar es esa copia.
    await conFechas();
    const [beta] = await db.select().from(edicion).where(eq(edicion.titulo, 'Beta'));
    const [u] = await db.select().from(usuario);
    await db.insert(ejemplar).values({
      edicionId: beta.id, propietarioId: u.id, tipo: 'fisico', creado: new Date()
    });

    const libros = await edicionesFiltradas([], {}, 'recientes');
    expect(libros[0].titulo).toBe('Beta');
  });

  it('el orden convive con los filtros de faceta', async () => {
    await biblioteca();
    const soloSpa = uno('idioma', 'spa');
    const alfabetico = await edicionesFiltradas(soloSpa);
    const recientes = await edicionesFiltradas(soloSpa, {}, 'recientes');

    // Los mismos libros, en otro orden: el filtro no lo decide el orden.
    expect(new Set(recientes.map((l) => l.edicionId)))
      .toEqual(new Set(alfabetico.map((l) => l.edicionId)));
    expect(recientes.length).toBeGreaterThan(1);
  });

  it('pagina sin repetir ni perder libros aunque entren todos a la vez', async () => {
    // El caso real: una importación de Calibre da de alta miles de libros en el mismo
    // segundo. Sin desempatar por id, el orden dentro del lote lo decide el
    // planificador y puede cambiar entre páginas — la misma edición saldría en la
    // página 1 y en la 2, y otra en ninguna.
    const [casa] = await db.insert(localizacion).values({ nombre: 'Casa' }).returning();
    const [u] = await db.insert(usuario).values({
      nombre: 'Fede', email: 'f@e.com', hashPassword: 'x', localizacionId: casa.id
    }).returning();
    const [o] = await db.insert(obra).values({
      tituloCanonico: 'Lote', tituloNorm: 'lote'
    }).returning();

    const mismoInstante = new Date();
    for (let i = 0; i < 20; i++) {
      const [ed] = await db.insert(edicion).values({
        obraId: o.id, titulo: `Libro ${i}`, tituloNorm: `libro ${i}`, idioma: 'spa'
      }).returning();
      await db.insert(ejemplar).values({
        edicionId: ed.id, propietarioId: u.id, tipo: 'fisico', creado: mismoInstante
      });
    }

    const p1 = await edicionesFiltradas([], { limite: 10, desplazamiento: 0 }, 'recientes');
    const p2 = await edicionesFiltradas([], { limite: 10, desplazamiento: 10 }, 'recientes');
    const ids = [...p1, ...p2].map((l) => l.edicionId);

    expect(ids).toHaveLength(20);
    expect(new Set(ids).size).toBe(20);
  });
});

describe('la faceta de dónde está', () => {
  beforeEach(limpiarTablas);

  /**
   * Dos casas. En «Casa» hay dos estantes: Cien años en el primero, Rayuela en
   * el segundo y también Cien años —la misma edición en dos estantes, que es lo
   * que separa el conteo de la casa de la suma de sus estantes—. La otra casa
   * queda vacía, y Dune queda con un ejemplar digital.
   */
  async function conSitios() {
    const { u, cien, rayuela, dune } = await biblioteca();
    const [casa] = await db.select().from(localizacion).where(eq(localizacion.nombre, 'Casa'));
    const [otra] = await db.insert(localizacion).values({ nombre: 'Altillo' }).returning();
    const [estante1] = await db.insert(sitio)
      .values({ localizacionId: casa!.id, nombre: 'estante 1', orden: 0 }).returning();
    const [estante2] = await db.insert(sitio)
      .values({ localizacionId: casa!.id, nombre: 'estante 2', orden: 1 }).returning();
    await db.insert(sitio).values({ localizacionId: otra.id, nombre: 'caja' });

    // `biblioteca()` ya dejó un físico de Cien años sin sitio: se le pone uno.
    await db.update(ejemplar).set({ sitioId: estante1.id })
      .where(eq(ejemplar.edicionId, cien!.edicionId));
    await db.insert(ejemplar).values({
      edicionId: cien!.edicionId, propietarioId: u.id, tipo: 'fisico', sitioId: estante2.id
    });
    await db.insert(ejemplar).values({
      edicionId: rayuela!.edicionId, propietarioId: u.id, tipo: 'fisico', sitioId: estante2.id
    });
    await db.insert(ejemplar).values({
      edicionId: dune!.edicionId, propietarioId: u.id, tipo: 'digital', calibreBookId: 1
    });

    return { u, casa: casa!, otra, estante1, estante2, cien, rayuela, dune };
  }

  it('trae cada casa con sus estantes debajo, y la casa primero', async () => {
    const { casa, estante1, estante2 } = await conSitios();
    const d = await localizacionesConSitios();

    expect(d.map((x) => x.valor)).toEqual([
      `casa:${casa.id}`, `sitio:${estante1.id}`, `sitio:${estante2.id}`
    ]);
    expect(d.map((x) => x.etiqueta)).toEqual(['Toda la casa', 'estante 1', 'estante 2']);
    expect(d.every((x) => x.grupo === 'Casa')).toBe(true);
  });

  it('cuenta ediciones, así que la casa no es la suma de sus estantes', async () => {
    // Cien años está en los dos estantes: suma 1 en cada uno y 1 en la casa.
    const { casa, estante1, estante2 } = await conSitios();
    const d = await localizacionesConSitios();
    const conteo = (valor: string) => d.find((x) => x.valor === valor)?.conteo;

    expect(conteo(`sitio:${estante1.id}`)).toBe(1);
    expect(conteo(`sitio:${estante2.id}`)).toBe(2);
    expect(conteo(`casa:${casa.id}`)).toBe(2);
  });

  it('no ofrece una casa ni un estante sin nada dentro', async () => {
    // «Altillo» y su caja existen y están vacíos: ofrecerlos es un callejón.
    const { otra } = await conSitios();
    const d = await localizacionesConSitios();
    expect(d.map((x) => x.valor)).not.toContain(`casa:${otra.id}`);
    expect(d.every((x) => x.grupo !== 'Altillo')).toBe(true);
  });

  it('filtra por casa entera y por estante suelto', async () => {
    const { casa, estante1, cien, rayuela } = await conSitios();

    const enLaCasa = await edicionesFiltradas(uno('localizacion', `casa:${casa.id}`));
    expect(enLaCasa.map((l) => l.edicionId).sort())
      .toEqual([cien!.edicionId, rayuela!.edicionId].sort());

    const enElPrimero = await edicionesFiltradas(uno('localizacion', `sitio:${estante1.id}`));
    expect(enElPrimero.map((l) => l.edicionId)).toEqual([cien!.edicionId]);
  });

  it('deja afuera lo que no está en ninguna casa', async () => {
    // Dune solo tiene ejemplar digital, y `ejemplar_digital_ck` le prohíbe
    // tener sitio. «1984» y «Últimos testigos» no tienen ejemplar ninguno.
    const { casa, dune } = await conSitios();
    const r = await edicionesFiltradas([{ campo: 'localizacion', valor: `casa:${casa.id}` }]);
    expect(r.map((l) => l.edicionId)).not.toContain(dune!.edicionId);
    expect(r).toHaveLength(2);
  });

  it('un valor ilegible no amplía el resultado', async () => {
    // La regla de `dondeDe`: descartar un filtro roto mostraría MÁS libros que
    // la URL buena.
    await conSitios();
    for (const basura of ['cualquiera', 'casa:0', 'sitio:abc', '3']) {
      expect(await edicionesFiltradas([{ campo: 'localizacion', valor: basura }])).toEqual([]);
    }
  });

  it('se combina con otra faceta, restando', async () => {
    const { casa, cien } = await conSitios();
    const [t] = await db.select().from(tag).where(eq(tag.nombre, 'Realismo mágico'));
    const r = await edicionesFiltradas([
      { campo: 'localizacion', valor: `casa:${casa.id}` },
      { campo: 'etiqueta', valor: String(t!.id) }
    ]);
    expect(r.map((l) => l.edicionId)).toEqual([cien!.edicionId]);
  });

  it('el índice se cuenta contra los filtros de las otras facetas', async () => {
    // Con «Realismo mágico» puesto, el estante 2 baja de 2 a 1: Rayuela no la
    // tiene. Es lo mismo que hacen las otras seis.
    const { estante2 } = await conSitios();
    const [t] = await db.select().from(tag).where(eq(tag.nombre, 'Realismo mágico'));
    const d = await localizacionesConSitios([{ campo: 'etiqueta', valor: String(t!.id) }]);
    expect(d.find((x) => x.valor === `sitio:${estante2.id}`)?.conteo).toBe(1);
  });

  it('nombra un sitio con su casa delante, y una casa sola', async () => {
    const { casa, estante1 } = await conSitios();
    const f = faceta('localizacion')!;
    expect(await f.nombreDe(`sitio:${estante1.id}`)).toBe('Casa · estante 1');
    expect(await f.nombreDe(`casa:${casa.id}`)).toBe('Casa');
  });

  it('un valor que no existe es 404 y no una lista vacía', async () => {
    await conSitios();
    const f = faceta('localizacion')!;
    expect(await f.nombreDe('casa:99999')).toBeNull();
    expect(await f.nombreDe('sitio:99999')).toBeNull();
    expect(await f.nombreDe('cualquiera')).toBeNull();
  });

  describe('la lista pasa a ser de copias', () => {
    it('el mismo libro en dos estantes sale dos veces, con su sitio', async () => {
      // Es la razón de todo esto: con una lista de ediciones, la copia del
      // segundo estante no tiene dónde mostrarse.
      const { casa, cien } = await conSitios();
      const r = await ejemplaresFiltrados(uno('localizacion', `casa:${casa.id}`));

      const suyas = r.filter((x) => x.edicionId === cien!.edicionId);
      expect(suyas).toHaveLength(2);
      expect(suyas.map((x) => x.sitioNombre).sort()).toEqual(['estante 1', 'estante 2']);
      expect(suyas.every((x) => x.localizacionNombre === 'Casa')).toBe(true);
      // Y son renglones distintos de verdad, no el mismo repetido.
      expect(new Set(suyas.map((x) => x.ejemplarId)).size).toBe(2);
    });

    it('filtrando por un estante trae SOLO la copia de ese estante', async () => {
      // El `exists` sobre la edición dice qué ediciones entran; hace falta
      // además acotar la copia, o saldría también la del otro estante porque su
      // edición cumple.
      const { estante1, cien } = await conSitios();
      const r = await ejemplaresFiltrados(uno('localizacion', `sitio:${estante1.id}`));
      expect(r).toHaveLength(1);
      expect(r[0].edicionId).toBe(cien!.edicionId);
      expect(r[0].sitioNombre).toBe('estante 1');
    });

    it('cuenta copias y no ediciones, para que la paginación cierre', async () => {
      const { casa, estante1 } = await conSitios();
      // En la casa hay 3 copias (Cien años en dos estantes, Rayuela en uno)
      // sobre 2 ediciones.
      expect(await contarEjemplaresFiltrados(uno('localizacion', `casa:${casa.id}`))).toBe(3);
      expect(await contarFiltradas(uno('localizacion', `casa:${casa.id}`))).toBe(2);
      expect(await contarEjemplaresFiltrados(uno('localizacion', `sitio:${estante1.id}`))).toBe(1);
    });

    it('no trae digitales ni copias sin sitio', async () => {
      const { casa } = await conSitios();
      const r = await ejemplaresFiltrados(uno('localizacion', `casa:${casa.id}`));
      expect(r.every((x) => x.tieneFisico)).toBe(true);
      expect(r.every((x) => x.sitioNombre !== null)).toBe(true);
    });

    it('un valor ilegible no amplía la lista de copias', async () => {
      await conSitios();
      expect(await ejemplaresFiltrados(uno('localizacion', 'cualquiera'))).toEqual([]);
      expect(await contarEjemplaresFiltrados(uno('localizacion', 'sitio:abc'))).toBe(0);
    });

    it('se combina con otra faceta', async () => {
      const { casa, cien } = await conSitios();
      const [t] = await db.select().from(tag).where(eq(tag.nombre, 'Realismo mágico'));
      const r = await ejemplaresFiltrados([
        { campo: 'localizacion', valor: `casa:${casa.id}` },
        { campo: 'etiqueta', valor: String(t!.id) }
      ]);
      // Las dos copias de Cien años, y ninguna de Rayuela.
      expect(r).toHaveLength(2);
      expect(r.every((x) => x.edicionId === cien!.edicionId)).toBe(true);
    });

    it('la pantalla entera cambia de unidad, y solo con este filtro puesto', async () => {
      // El branch que decide entre copias y ediciones vive en
      // `pantallaExplorar`: probar solo las consultas lo dejaría sin cubrir.
      const { casa, cien } = await conSitios();

      const porCopia = await pantallaExplorar(
        'localizacion', `casa:${casa.id}`, new URL('http://x/explorar/localizacion'));
      expect(porCopia.total).toBe(3);
      expect(porCopia.libros.filter((l) => l.edicionId === cien!.edicionId)).toHaveLength(2);
      expect(porCopia.libros.every((l) => 'sitioNombre' in l)).toBe(true);

      // Y sin el filtro sigue siendo una lista de ediciones: las otras seis
      // facetas no cambian de unidad.
      const porEdicion = await pantallaExplorar(
        'idioma', 'spa', new URL('http://x/explorar/idioma'));
      expect(porEdicion.libros.every((l) => !('sitioNombre' in l))).toBe(true);
      expect(new Set(porEdicion.libros.map((l) => l.edicionId)).size)
        .toBe(porEdicion.libros.length);
    });

    it('pagina sin repetir ni perder copias', async () => {
      const { casa } = await conSitios();
      const p1 = await ejemplaresFiltrados(
        uno('localizacion', `casa:${casa.id}`), { limite: 2, desplazamiento: 0 });
      const p2 = await ejemplaresFiltrados(
        uno('localizacion', `casa:${casa.id}`), { limite: 2, desplazamiento: 2 });
      const ids = [...p1, ...p2].map((x) => x.ejemplarId);
      expect(ids).toHaveLength(3);
      expect(new Set(ids).size).toBe(3);
    });
  });
});

describe('faceta de formato: papel o ebook', () => {
  beforeEach(limpiarTablas);

  /** «Cien años» ya trae su copia de papel. Dune queda en las dos y Rayuela, dada de baja. */
  async function conFormatos() {
    const b = await biblioteca();
    await db.insert(ejemplar).values([
      { edicionId: b.cien!.edicionId, propietarioId: b.u.id, tipo: 'fisico' },
      { edicionId: b.dune!.edicionId, propietarioId: b.u.id, tipo: 'fisico' },
      { edicionId: b.dune!.edicionId, propietarioId: b.u.id, tipo: 'digital', calibreBookId: 99 },
      { edicionId: b.rayuela!.edicionId, propietarioId: b.u.id, tipo: 'fisico', retiradoEn: new Date() }
    ]);
    return b;
  }

  const titulos = async (filtros: Filtro[]) =>
    (await edicionesFiltradas(filtros)).map((l) => l.titulo).sort();

  it('el índice cuenta libros, no copias, y no cuenta los dados de baja', async () => {
    await conFormatos();
    expect(await faceta('formato')!.indice()).toEqual([
      { valor: 'fisico', etiqueta: 'Físico', conteo: 2 },
      { valor: 'digital', etiqueta: 'Ebook', conteo: 1 }
    ]);
    expect(await faceta('formato')!.total()).toBe(2);
  });

  it('filtra por papel aunque la copia no tenga sitio', async () => {
    await conFormatos();
    expect(await titulos(uno('formato', 'fisico'))).toEqual(['Cien años de soledad', 'Dune']);
    expect(await contarFiltradas(uno('formato', 'fisico'))).toBe(2);
  });

  it('se combina con otras facetas, y sus cifras las respetan', async () => {
    await conFormatos();
    expect(await titulos([...uno('formato', 'fisico'), { campo: 'idioma', valor: 'eng' }]))
      .toEqual(['Dune']);
    expect(await faceta('formato')!.indice({ filtros: uno('idioma', 'spa') }))
      .toEqual([{ valor: 'fisico', etiqueta: 'Físico', conteo: 1 }]);
  });

  it('un valor inventado no devuelve nada y no tiene nombre', async () => {
    await conFormatos();
    expect(await titulos(uno('formato', 'pergamino'))).toEqual([]);
    expect(await faceta('formato')!.nombreDe('pergamino')).toBeNull();
    expect(await faceta('formato')!.nombreDe('fisico')).toBe('Físico');
  });
});
