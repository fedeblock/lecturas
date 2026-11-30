/**
 * Sincronizado de la biblioteca de Calibre.
 *
 * ⚠️ NINGUNA función de este módulo comprueba quién la llama. `sincronizarCalibre`
 * confía por completo en su invocante: da de alta ejemplares digitales a nombre
 * del `propietarioId` que le pasen y lee la ruta que le pasen. **Toda ruta que
 * la invoque tiene que poner su propia guarda**, y tiene que ponerla DENTRO de
 * la acción: en un POST el `load` de la página no corre, así que un `error(403)`
 * en el `load` no protege nada.
 *
 * El patrón es el de `src/routes/admin/revision/+page.server.ts`:
 *
 *     if (locals.usuario?.rol !== 'admin') return fail(403, { error: 'No autorizado.' });
 *
 * Esta advertencia vive acá, junto al código que se apoya en ella, y no solo
 * en un comentario de una ruta suelta que nadie lee al escribir la siguiente.
 */
import { createHash } from 'node:crypto';
import { m } from '$lib/paraglide/messages.js';
import { and, count, eq, inArray, isNotNull, isNull, ne, sql } from 'drizzle-orm';
import { db } from '../db';
import {
  edicion,
  edicionTag,
  ejemplar,
  prestamo,
  calibreEspejo,
  tag,
  revisionDuplicado,
  type Ejemplar
} from '../db/schema';
import { encolarIndexacionSemantica } from '../busqueda/cola-indexacion';
import { normalizarIsbn, normalizarTitulo } from '../catalogo/normalizar';
import { resolver, altaLibro } from '../catalogo/resolver';
import { vincularTag } from '../catalogo/tags';
import { leerLibrosCalibre, type LibroCalibre, type FormatoEjemplar } from './leer-metadata';

export type ResumenSync = {
  leidos: number;
  nuevos: number;
  /** Ya estaban y algún metadato cambió en Calibre. */
  actualizados: number;
  /** Ya estaban y no hubo nada que cambiar. */
  existentes: number;
  /**
   * Cuántos se saltaron por huella, sin consultarlos ni uno por uno.
   *
   * Es un **subconjunto de `existentes`**, no un quinto contador: la suma que
   * da `leidos` sigue siendo nuevos + actualizados + existentes.
   */
  omitidos: number;
  /** Ebooks borrados de Calibre que se borraron acá. */
  borrados: number;
  /** Ebooks borrados de Calibre que se RETIRARON porque tenían préstamos. */
  retirados: number;
  /**
   * Metadatos que Calibre traía y NO se escribieron porque chocaban con otra
   * fila. Hoy solo el ISBN, que es el único campo con unicidad.
   */
  conflictos: number;
  /**
   * Libros que reventaron por un motivo no previsto y se saltaron.
   *
   * Distinto de `conflictos`, que es un caso conocido y atendido: esto es la red
   * de seguridad, y un número distinto de cero merece mirarse.
   */
  fallidos: number;
  /**
   * Ebooks que faltaban en Calibre y NO se dieron de baja.
   *
   * Dos motivos, los dos deliberados: el libro está prestado ahora mismo, o la
   * guarda de encogimiento paró todas las bajas de la corrida.
   */
  bajasOmitidas: number;
  /**
   * Vínculos edición–tag creados y borrados por la reconciliación.
   *
   * Van aparte y NO entran en la suma de arriba: la reconciliación es una
   * pasada por edición, no por libro, y toca ediciones cuyos libros se
   * saltaron por huella. Un libro omitido suma `existentes` y `omitidos` y se
   * va; sin estos dos contadores podría perder tags sin que nada lo dijera,
   * que es justo lo que `bajasOmitidas` y `conflictos` existen para evitar.
   */
  tagsAgregados: number;
  tagsBorrados: number;
};

/**
 * Cada libro leído cae en exactamente uno de los tres primeros contadores.
 * Los de tags no: cuentan vínculos, no libros.
 */
export const RESUMEN_VACIO: Omit<ResumenSync, 'leidos'> = {
  nuevos: 0, actualizados: 0, existentes: 0, omitidos: 0,
  conflictos: 0, fallidos: 0, borrados: 0, retirados: 0, bajasOmitidas: 0,
  tagsAgregados: 0, tagsBorrados: 0
};

/**
 * Si Calibre trae menos de esta fracción de los ebooks que ya hay, no se da de
 * baja NINGUNO.
 *
 * La guarda de biblioteca vacía cubre «el volumen no está montado». Esta cubre
 * el caso peor, que no está vacío y sí borra: apuntar `CALIBRE_LIBRARY_PATH` a
 * OTRA biblioteca, más chica. Sin ella, un sync contra la librería equivocada se
 * llevaría por delante casi todos los ebooks del catálogo en una corrida.
 *
 * Un medio, y es una convención: borrar de golpe más de la mitad de la
 * biblioteca no es una tarde de limpieza, es un error de configuración. Cuando
 * salta, el sync hace igual las altas y las correcciones —eso no destruye nada—
 * y solo se salta las bajas, contándolas en `bajasOmitidas` para que la pantalla
 * lo diga en vez de callarse.
 */
const FRACCION_MINIMA_PARA_BAJAS = 0.5;

/**
 * Huella de lo que el sync escribiría de este libro.
 *
 * Cubre exactamente los campos que acaban en `edicion` y `ejemplar`, y ninguno
 * más: un cambio en cualquier otro sitio de Calibre no tiene efecto en el
 * catálogo y no debe forzar un reproceso. Si algún día el sync empieza a
 * escribir un campo nuevo, **hay que añadirlo acá** — si no, ese campo dejaría
 * de propagarse en cuanto el resto del libro estuviera estable.
 */
function huellaLibro(libro: LibroCalibre): string {
  const material = JSON.stringify([
    libro.titulo, libro.autores, libro.idioma, libro.isbn ?? null,
    libro.editorial ?? null, libro.anio ?? null, libro.paginas ?? null,
    libro.sinopsis ?? null, libro.tags ?? [], libro.formatos,
    libro.portadaRuta ?? null
  ]);
  return createHash('sha256').update(material).digest('hex');
}

function normalizarPaginas(paginas: number | null | undefined): number | null {
  return Number.isInteger(paginas) && Number(paginas) > 0 ? Number(paginas) : null;
}

function normalizarTags(tags: string[] | undefined): string[] {
  return [...new Set((tags ?? []).map((nombre) => nombre.trim()).filter(Boolean))]
    .sort();
}

function normalizarLibroCalibre(libro: LibroCalibre): LibroCalibre {
  return {
    ...libro,
    isbn: normalizarIsbn(libro.isbn),
    paginas: normalizarPaginas(libro.paginas),
    tags: normalizarTags(libro.tags)
  };
}

/**
 * La regla que gobierna toda actualización desde Calibre: **completar y
 * corregir, nunca borrar.** Un campo se toca solo cuando Calibre trae un
 * valor Y ese valor difiere del guardado.
 *
 * El motivo no es teórico: el resolvedor funde ediciones, así que un
 * ejemplar digital puede colgar de una edición que creó el importador CSV
 * con datos más ricos que los de Calibre. Si Calibre no tiene sinopsis y la
 * edición sí, la sinopsis se queda.
 */
function aporta<T>(entrante: T | null | undefined, guardado: T | null): boolean {
  if (entrante === null || entrante === undefined || entrante === '') return false;
  return entrante !== guardado;
}

/**
 * Los formatos como texto comparable, ordenado por nombre para no depender del
 * orden de la lista. Incluye el tamaño: un fichero reemplazado en Calibre
 * conserva el formato y cambia de tamaño, y eso es un cambio real que la ficha
 * muestra.
 *
 * Un tamaño ausente se compara como cadena vacía, no como cero: así una fila
 * migrada sin tamaño se distingue del EPUB de 0 bytes que existe de verdad en
 * la biblioteca.
 */
function huellaFormatos(lista: FormatoEjemplar[] | null): string {
  return [...(lista ?? [])]
    .map((f) => `${f.formato.trim().toUpperCase()}:${f.bytes ?? ''}`)
    .filter((s) => !s.startsWith(':'))
    .sort()
    .join(',');
}

/**
 * Pone al día una edición y su ejemplar con lo que trae Calibre. Devuelve el
 * ID de la edición si algo cambió de verdad —`null` si quedó intacta— y cuántos
 * campos se dejaron sin escribir por chocar con otra fila.
 *
 * **No reestructura la relación obra/autores a propósito.** Si en Calibre
 * cambian los autores se actualiza `edicion.autores_texto` —que es lo que
 * alimenta el índice de búsqueda— pero no se toca `obra_autor`, ni se crean
 * obras o autores nuevos. Reasignar la autoría de una obra que puede estar
 * compartida por varias ediciones (la española, la inglesa, la de bolsillo)
 * es una decisión de otro tamaño que un sync automático no debería tomar
 * solo: la consecuencia conocida y aceptada es que, en ese caso, el texto
 * indexado y `obra_autor` pueden discrepar hasta que una persona lo arregle.
 */
type Actualizacion = { edicionId: number | null; conflictos: number };

async function actualizarDesdeCalibre(
  ya: Ejemplar, libro: LibroCalibre
): Promise<Actualizacion> {
  // Los formatos viven en el ejemplar, no en la edición: añadir un MOBI a un
  // libro que entró como EPUB solo se notaba dando de alta el ejemplar.
  const entrantes = huellaFormatos(libro.formatos);
  const formatosCambian = entrantes !== huellaFormatos(ya.formatos);
  if (formatosCambian) {
    // Se guarda en el orden que fijó `ordenarFormatos` al leer Calibre, no
    // ordenado por nombre: ese orden es el que ofrece la ficha, y el primero
    // es el que recibe quien descarga sin elegir.
    await db.update(ejemplar)
      .set({ formatos: libro.formatos })
      .where(eq(ejemplar.id, ya.id));
  }

  if (formatosCambian) {
    await db.update(edicion).set({ actualizado: new Date() }).where(eq(edicion.id, ya.edicionId));
  }

  // Una edición a la que apunta más de un libro de Calibre no tiene un dueño
  // de sus metadatos, y el sync no elige por su cuenta cuál manda.
  //
  // No es hipotético: en una biblioteca real, algunas ediciones reciben dos o tres
  // libros de Calibre porque `normalizarTitulo` descarta el paréntesis final
  // ("Hugo Awards (Volume 1)" y "(Volume 3)" normalizan igual) y ambos
  // comparten ISBN, así que el resolvedor los funde en el paso 1. Sin esta
  // guarda cada corrida los hacía turnarse el título y la sinopsis de esa
  // edición: 41 "actualizados" por corrida, para siempre, sin que nada
  // cambiara en Calibre. Medido: con la guarda, la tercera corrida seguida
  // da 0 actualizados; sin ella, 41.
  //
  // Separar esas ediciones es trabajo humano y ya existe la pantalla para
  // hacerlo (/admin/revision, rama "separar"); pisarlas automáticamente sería
  // justo lo contrario de lo que hace el resto de este proyecto.
  const [{ cuantos }] = await db
    .select({ cuantos: count() })
    .from(ejemplar)
    .where(and(eq(ejemplar.edicionId, ya.edicionId), isNotNull(ejemplar.calibreBookId)));
  if (cuantos > 1) return { edicionId: formatosCambian ? ya.edicionId : null, conflictos: 0 };

  const [e] = await db.select().from(edicion).where(eq(edicion.id, ya.edicionId)).limit(1);
  // Un ejemplar sin edición no puede existir (la FK es notNull), pero leerlo
  // por separado deja la puerta teórica abierta: no hay nada que actualizar.
  if (!e) return { edicionId: null, conflictos: 0 };

  const cambios: Partial<typeof edicion.$inferInsert> = {};

  if (aporta(libro.titulo, e.titulo)) cambios.titulo = libro.titulo;
  // El normalizado se deriva del título, nunca se compara contra Calibre:
  // así los dos no pueden divergir.
  const tituloNorm = libro.titulo ? normalizarTitulo(libro.titulo) : '';
  if (aporta(tituloNorm, e.tituloNorm)) cambios.tituloNorm = tituloNorm;

  if (aporta(libro.idioma, e.idioma)) cambios.idioma = libro.idioma;
  /*
    El ISBN es el ÚNICO campo con unicidad (`edicion_isbn13_uq`), así que es el
    único que puede hacer fallar el UPDATE. Se comprueba antes en vez de dejar
    que reviente.

    Pasó en producción el 06/08/2026: la edición 333 ya tenía el ISBN
    9788448006877, en Calibre se le puso el mismo al libro de la edición 1683
    —son el mismo libro entrado dos veces— y la excepción salía de
    `sincronizarCalibre` y **abortaba la corrida entera**, dejando sin procesar
    todo lo que venía después.

    No se fuerza ni se elige un ganador: dos ediciones con el mismo ISBN son un
    duplicado que hay que fundir a mano, y el sync no toma esa decisión solo. Se
    deja el ISBN como estaba y se cuenta, para que la pantalla lo diga.
  */
  let conflictos = 0;
  if (aporta(libro.isbn, e.isbn13)) {
    const [choque] = await db.select({ id: edicion.id }).from(edicion)
      .where(and(eq(edicion.isbn13, libro.isbn!), ne(edicion.id, e.id)))
      .limit(1);
    if (choque) conflictos++;
    else cambios.isbn13 = libro.isbn ?? null;
  }
  if (aporta(libro.editorial, e.editorial)) cambios.editorial = libro.editorial ?? null;
  // La portada se completa y se corrige como todo lo demás, pero nunca se
  // borra: si Calibre pierde la suya y la edición tiene una, se queda. La
  // guarda de más arriba ya impide tocar las ediciones que reciben varios
  // libros de Calibre, así que dos portadas no pueden turnarse.
  if (aporta(libro.portadaRuta, e.portadaRuta)) cambios.portadaRuta = libro.portadaRuta ?? null;
  // `anio` sale de `books.pubdate`, que `leerLibrosCalibre` normaliza: el
  // centinela '0101-01-01' de Calibre (son cientos en una biblioteca grande) llega como
  // null, y el desfase de UTC del 31 de diciembre ya viene corregido.
  if (aporta(libro.anio, e.anio)) cambios.anio = libro.anio ?? null;
  if (aporta(libro.paginas, e.paginas)) cambios.paginas = libro.paginas ?? null;
  if (aporta(libro.sinopsis, e.sinopsis)) cambios.sinopsis = libro.sinopsis ?? null;
  // Se completan y se corrigen como el resto, con la misma regla de `aporta`:
  // un valor ausente en Calibre nunca borra el guardado.
  if (aporta(libro.asin, e.asin)) cambios.asin = libro.asin ?? null;
  if (aporta(libro.goodreadsId, e.goodreadsId)) cambios.goodreadsId = libro.goodreadsId ?? null;

  const autoresTexto = libro.autores.join(', ');
  if (aporta(autoresTexto, e.autoresTexto)) cambios.autoresTexto = autoresTexto;

  const huboCambiosEdicion = Object.keys(cambios).length > 0;
  if (huboCambiosEdicion) {
    // `actualizado` se toca solo cuando algo cambió de verdad. Escribirlo en
    // cada corrida convertiría la columna en "última vez que corrió el
    // sync", que no es lo que dice su nombre.
    await db.update(edicion)
      .set({ ...cambios, actualizado: new Date() })
      .where(eq(edicion.id, e.id));
  }


  // Los tags NO se tocan acá. Son un conjunto por edición, y una edición puede
  // recibir varios libros de Calibre: reconciliarlos libro a libro los haría
  // turnarse. Se resuelven en `reconciliarTags`, en una pasada final sobre la
  // unión de lo que traen todos los libros de cada edición.
  return {
    edicionId: huboCambiosEdicion || formatosCambian ? e.id : null,
    conflictos
  };
}

type CambioTags = { agregados: number; borrados: number; edicionesTocadas: number[] };

type EjecutorTags = Pick<typeof db, 'select' | 'insert' | 'update' | 'delete'>;

/**
 * Deja los tags de estas ediciones iguales a lo que dice Calibre.
 *
 * **Corre siempre dentro de la transacción de quien llama:** borrar un tag y no
 * llegar a encolar la reindexación deja el índice semántico afirmando algo que
 * ya no es cierto, sin nada que lo vuelva a disparar.
 *
 * `verdad` mapea cada edición al conjunto de tags de TODOS los libros de
 * Calibre que le apuntan. La unión, y no el último libro que se procesó: unas
 * Algunas ediciones de una biblioteca real reciben dos o tres libros, y tomar uno
 * solo los haría turnarse el conjunto en cada corrida. Un conjunto no depende
 * del orden, así que esto es idempotente — que es lo que permite reconciliar
 * también esas ediciones, a diferencia de los campos escalares que
 * `actualizarDesdeCalibre` deja fuera por esa misma razón.
 *
 * **Solo borra lo que es suyo.** Un vínculo que además afirman el
 * enriquecimiento o el usuario no se borra: se le baja `de_calibre` y
 * sobrevive. La fila se va únicamente cuando no queda ningún origen.
 *
 * Una edición con el conjunto vacío pierde todos sus tags de Calibre. Es
 * deliberado y se aparta de la regla de `aporta()`: en un conjunto, «ninguno»
 * es un valor, no una ausencia de opinión.
 */
async function reconciliarTags(
  verdad: Map<number, Set<string>>, ejecutor: EjecutorTags
): Promise<CambioTags> {
  const vacio: CambioTags = { agregados: 0, borrados: 0, edicionesTocadas: [] };
  const edicionIds = [...verdad.keys()];
  if (edicionIds.length === 0) return vacio;

  // Una consulta para todas las ediciones, no una por edición: en la
  // biblioteca real son miles de ediciones y de vínculos.
  const actuales = await ejecutor
    .select({
      edicionId: edicionTag.edicionId,
      tagId: edicionTag.tagId,
      nombre: tag.nombre,
      deCalibre: edicionTag.deCalibre,
      deEnriquecimiento: edicionTag.deEnriquecimiento,
      deUsuario: edicionTag.deUsuario
    })
    .from(edicionTag)
    .innerJoin(tag, eq(tag.id, edicionTag.tagId))
    .where(inArray(edicionTag.edicionId, edicionIds));

  const porEdicion = new Map<number, typeof actuales>();
  for (const fila of actuales) {
    const lista = porEdicion.get(fila.edicionId);
    if (lista) lista.push(fila);
    else porEdicion.set(fila.edicionId, [fila]);
  }

  const cambio: CambioTags = { agregados: 0, borrados: 0, edicionesTocadas: [] };

  for (const [edicionId, deberia] of verdad) {
    const guardados = porEdicion.get(edicionId) ?? [];
    const porNombre = new Map(guardados.map((f) => [f.nombre, f]));
    let toco = false;

    for (const nombre of deberia) {
      const ya = porNombre.get(nombre);
      if (ya) {
        // Ya está, pero puede que lo pusiera otro. Marcarlo es lo que evita
        // que el próximo borrado en Calibre lo trate como ajeno y lo deje.
        if (!ya.deCalibre) {
          await ejecutor.update(edicionTag).set({ deCalibre: true })
            .where(and(eq(edicionTag.edicionId, edicionId), eq(edicionTag.tagId, ya.tagId)));
        }
        continue;
      }
      await vincularTag(edicionId, nombre, 'calibre', ejecutor);
      cambio.agregados++;
      toco = true;
    }

    // Agrupados por edición y no de a uno: la primera corrida sobre la
    // biblioteca real borra cientos de vínculos, y de a uno son cientos de idas y vueltas
    // dentro de la misma transacción.
    const aDesmarcar: number[] = [];
    const aBorrar: number[] = [];
    for (const fila of guardados) {
      if (!fila.deCalibre || deberia.has(fila.nombre)) continue;
      if (fila.deEnriquecimiento || fila.deUsuario) aDesmarcar.push(fila.tagId);
      else aBorrar.push(fila.tagId);
    }
    if (aDesmarcar.length > 0) {
      await ejecutor.update(edicionTag).set({ deCalibre: false }).where(and(
        eq(edicionTag.edicionId, edicionId), inArray(edicionTag.tagId, aDesmarcar)
      ));
    }
    if (aBorrar.length > 0) {
      await ejecutor.delete(edicionTag).where(and(
        eq(edicionTag.edicionId, edicionId), inArray(edicionTag.tagId, aBorrar)
      ));
      cambio.borrados += aBorrar.length;
      toco = true;
    }

    // Solo si la edición ganó o perdió un tag. Cambiar una marca sin cambiar
    // el conjunto no altera lo que lee `indice-semantico.ts`, y reencolar por
    // eso sería pagar embeddings por nada.
    if (toco) cambio.edicionesTocadas.push(edicionId);
  }

  return cambio;
}

export async function sincronizarCalibre(opciones: {
  rutaLibreria: string;
  propietarioId: number;
  /**
   * Se llama cada `cadaCuantos` libros con el resumen parcial, para que una
   * corrida larga pueda mostrar avance. Se agrupa a propósito: llamarlo por
   * cada libro serían miles de escrituras extra por corrida.
   */
  alProgresar?: (parcial: ResumenSync) => Promise<void>;
  cadaCuantos?: number;
  encolar?: typeof encolarIndexacionSemantica;
  leerLibros?: typeof leerLibrosCalibre;
}): Promise<ResumenSync> {
  const libros = (opciones.leerLibros ?? leerLibrosCalibre)(opciones.rutaLibreria)
    .map(normalizarLibroCalibre);

  // Guarda contra un montaje a medias o una ruta mal configurada: una lectura
  // vacía no distingue "de verdad no hay nada que sincronizar" de "el volumen
  // no está montado o la ruta está mal". Como los ejemplares digitales ya no
  // se marcan ausentes al desaparecer (los ebooks de esta biblioteca son
  // DRM-free y no se pierden), un sync sobre una biblioteca vacía no tiene
  // ningún otro efecto que reportar "0 libros, nada que hacer" en silencio.
  // Esta guarda es la única señal de que algo está mal montado.
  // No quitar esta guarda para "simplificar": es la única razón por la que
  // ese caso no pasa inadvertido.
  if (libros.length === 0) {
    throw new Error(
      `La biblioteca de Calibre en "${opciones.rutaLibreria}" no devolvió ningún libro. ` +
      m.cat_sync_abortada()
    );
  }

  // Dos consultas para toda la biblioteca, en vez de una por libro. Antes el
  // bucle hacía como mínimo miles de idas y vueltas a Postgres aunque en Calibre
  // no hubiera cambiado absolutamente nada.
  const huellaGuardada = new Map(
    (await db.select().from(calibreEspejo)).map((f) => [f.calibreBookId, f.huella])
  );
  // La huella sola no basta: dice "este libro ya se absorbió", y esa
  // afirmación deja de ser cierta si el ejemplar desaparece por otro camino.
  // Sin esta segunda consulta, un ejemplar borrado a mano dejaría el libro
  // fuera del catálogo para siempre y en silencio.
  // Trae también la edición: es lo que necesita `reconciliarTags` para saber
  // qué tags le tocan a cada una sin volver a preguntar libro por libro.
  const conEjemplar = new Map(
    (await db.select({ id: ejemplar.calibreBookId, edicionId: ejemplar.edicionId, formatos: ejemplar.formatos })
      .from(ejemplar).where(isNotNull(ejemplar.calibreBookId)))
      .map((f) => [f.id!, { edicionId: f.edicionId, formatos: f.formatos }])
  );

  /*
    Lo que Calibre dice que tiene cada edición, armado ANTES del bucle.

    Antes y no dentro: así incluye los libros que el bucle se saltea por huella
    (más abajo), que son casi todos en una corrida normal. Esa es la diferencia
    entre reflejar los borrados de aquí en adelante y reflejar también los que
    ya se hicieron —cuya huella quedó absorbida y que, mirados libro a libro,
    no se volverían a revisar nunca—.

    Y armado sobre `libros` completo, no sobre los que el bucle logre procesar:
    si un libro revienta y comparte edición con otro que sí pasa, sus tags
    tienen que seguir contando para la unión o la reconciliación los borraría.
  */
  const verdadCalibre = new Map<number, Set<string>>();
  function anotarTags(edicionId: number, libro: LibroCalibre) {
    const conjunto = verdadCalibre.get(edicionId) ?? new Set<string>();
    for (const nombre of libro.tags ?? []) conjunto.add(nombre);
    verdadCalibre.set(edicionId, conjunto);
  }
  for (const libro of libros) {
    const existente = conEjemplar.get(libro.calibreBookId);
    if (existente) anotarTags(existente.edicionId, libro);
  }

  const resumen: ResumenSync = { leidos: libros.length, ...RESUMEN_VACIO };
  const cadaCuantos = opciones.cadaCuantos ?? 50;
  let procesados = 0;
  const absorbidos: { calibreBookId: number; huella: string }[] = [];
  const edicionesAfectadas = new Set<number>();

  for (const libro of libros) {
    /*
      Un libro que falla no se lleva la corrida por delante.

      El choque de ISBN de `actualizarDesdeCalibre` se atiende por su nombre,
      pero no se puede enumerar todo lo que un catálogo real trae: un `jsonb`
      imposible, una codificación rara, una fila a medias. Sin esta red, el
      primer libro roto abortaba la importación entera y los dos mil siguientes
      se quedaban sin procesar — que es exactamente lo que pasó en producción el
      06/08/2026.

      El error se CUENTA y no se traga en silencio: `fallidos` distinto de cero
      sale en la pantalla y en el script, y merece que alguien lo mire. Tampoco
      se guarda la huella del libro que falló, así que la corrida siguiente lo
      vuelve a intentar en vez de darlo por absorbido.
    */
    try {
      await procesarLibro(libro);
    } catch (e) {
      resumen.fallidos++;
      console.error(
        `[sync] libro ${libro.calibreBookId} («${libro.titulo}») falló y se salta:`,
        e instanceof Error ? e.message : e
      );
    }
    if (++procesados % cadaCuantos === 0) await opciones.alProgresar?.(resumen);
  }

  async function procesarLibro(libro: LibroCalibre) {
    const huella = huellaLibro(libro);

    const existente = conEjemplar.get(libro.calibreBookId);
    // El espejo heredado pudo confirmar metadatos sin reconciliar formatos.
    // La salida rápida comprueba también el estado realmente persistido.
    if (huellaGuardada.get(libro.calibreBookId) === huella && existente
      && huellaFormatos(existente.formatos) === huellaFormatos(libro.formatos)) {
      resumen.existentes++;
      resumen.omitidos++;
      return;
    }

    const [ya] = await db.select().from(ejemplar)
      .where(eq(ejemplar.calibreBookId, libro.calibreBookId)).limit(1);

    if (ya) {
      // Antes esta rama contaba y seguía sin mirar ningún metadato, así que
      // un título corregido o una sinopsis añadida en Calibre no llegaban
      // nunca al catálogo.
      const { edicionId, conflictos } = await actualizarDesdeCalibre(ya, libro);
      resumen.conflictos += conflictos;
      if (edicionId !== null) {
        resumen.actualizados++;
        edicionesAfectadas.add(edicionId);
      } else {
        resumen.existentes++;
        // Si el espejo no confirma esta huella, una corrida anterior pudo
        // persistir el catálogo pero fallar al confirmar espejo+cola. Esta
        // corrida recupera tanto un alta sin huella como un cambio H1 → H2.
        if (huellaGuardada.get(libro.calibreBookId) !== huella) {
          edicionesAfectadas.add(ya.edicionId);
        }
      }
      absorbidos.push({ calibreBookId: libro.calibreBookId, huella });
    } else {
      const r = await resolver(libro, { sinDudas: true });
      // El ISBN es único en el catálogo y en Calibre no: varios tomos comparten
      // uno. El libro entra igual, sin ese ISBN, y se cuenta como conflicto.
      const isbn = normalizarIsbn(libro.isbn);
      const [otraConEseIsbn] = isbn
        ? await db.select({ id: edicion.id }).from(edicion).where(and(
            eq(edicion.isbn13, isbn),
            r.tipo === 'edicion-existente' ? ne(edicion.id, r.edicionId) : undefined
          )).limit(1)
        : [];
      const entrante = otraConEseIsbn ? { ...libro, isbn: null } : libro;
      if (otraConEseIsbn) resumen.conflictos++;
      // Sin dudas no hay rama `revisar`, que es la única que devuelve null.
      const alta = (await altaLibro(entrante, r))!;

      const [nuevoEjemplar] = await db.insert(ejemplar).values({
        edicionId: alta.edicionId,
        propietarioId: opciones.propietarioId,
        tipo: 'digital',
        calibreBookId: libro.calibreBookId,
        formatos: libro.formatos
      }).returning();
      // `altaLibro` puede haber creado una edición completa o haber enlazado
      // el primer ejemplar Calibre a una edición canónica preexistente. En el
      // segundo caso hay que aplicar el mismo contrato de metadatos antes de
      // confirmar la huella; de otro modo páginas/tags (y un ISBN corregido)
      // quedarían marcados como absorbidos sin persistirse.
      if (r.tipo === 'edicion-existente') {
        resumen.conflictos += (await actualizarDesdeCalibre(nuevoEjemplar, entrante)).conflictos;
      }
      // La edición nace o se enlaza en esta corrida, así que no estaba en el
      // mapa de arriba. Se anota ahora para que la reconciliación le aplique
      // los tags de Calibre: en la rama `edicion-existente`, `altaLibro` no
      // los toca y de otro modo quedarían sin escribir pero con la huella
      // dada por absorbida.
      await db.update(edicion).set({ actualizado: new Date() }).where(eq(edicion.id, alta.edicionId));
      anotarTags(alta.edicionId, libro);
      resumen.nuevos++;
      edicionesAfectadas.add(alta.edicionId);
      absorbidos.push({ calibreBookId: libro.calibreBookId, huella });
    }
  }

  // Los casos de Calibre que quedaron apartados de corridas anteriores ya no
  // esperan nada: este sync da de alta todo lo que Calibre tiene. Dejarlos en la
  // pantalla invitaría a «separar» uno y tenerlo dos veces.
  await db.update(revisionDuplicado)
    .set({ resuelto: true })
    .where(and(
      eq(revisionDuplicado.resuelto, false),
      sql`${revisionDuplicado.payload}->>'fuente' = 'calibre'`
    ));

  /*
    ¿Encogió la biblioteca? Se decide ACÁ, antes de reconciliar tags.

    La guarda de más abajo frena las bajas, pero la reconciliación corre dentro
    de la transacción del espejo, que va primero: calculando esto donde se usa
    para las bajas, un sync contra la biblioteca equivocada ya habría borrado
    tags reales —y commiteado— cuando la guarda dice «no toques nada».

    Y los borraría de verdad, no en teoría: `verdadCalibre` se arma con
    `conEjemplar.get(calibreBookId)`, y los ids de Calibre empiezan en 1 en TODA
    biblioteca. Los de la equivocada colisionan en masa con los del catálogo y
    arrastran ediciones reales al mapa con el conjunto de tags de otros libros.

    Las altas y las correcciones escalares sí se hacen igual: pisan un valor y
    la corrida buena lo repone. Un vínculo borrado es una fila menos y su
    edición a reembeber.
  */
  const enCalibre = new Set(libros.map((l) => l.calibreBookId));
  const digitales = await db
    .select({
      id: ejemplar.id,
      calibreBookId: ejemplar.calibreBookId,
      estado: ejemplar.estado,
      edicionId: ejemplar.edicionId
    })
    .from(ejemplar)
    .where(and(
      eq(ejemplar.tipo, 'digital'),
      isNotNull(ejemplar.calibreBookId),
      isNull(ejemplar.retiradoEn)
    ));
  const ausentes = digitales.filter((d) => !enCalibre.has(d.calibreBookId!));
  const bibliotecaEncogio =
    ausentes.length > 0 && libros.length < digitales.length * FRACCION_MINIMA_PARA_BAJAS;

  /*
    Las huellas se guardan al final, de una vez, y no libro a libro: en la
    primera corrida eso serían miles de escrituras extra. Si la corrida se corta
    antes de llegar acá no se guarda ninguna y la siguiente rehace el trabajo
    — más lento, nunca incorrecto, porque el sync es idempotente.

    **La reconciliación de tags va DENTRO**, con el espejo y la cola. No es
    prolijidad: si se borrara un tag y después fallara el encolado, el tag ya
    no estaría pero la edición no se reindexaría, y el índice semántico
    seguiría devolviéndolo sin nada que volviera a disparar el arreglo —el
    libro se saltea por huella en la corrida siguiente, así que la
    reconciliación no encontraría ya nada que hacer—. Es el mismo motivo por el
    que el espejo y la cola comparten transacción desde el principio.

    Con la biblioteca encogida se reconcilia contra un mapa vacío, que no es lo
    mismo que reconciliar con conjuntos vacíos: sin ediciones, la pasada no
    mira ni toca nada.
  */
  const cambioTags = await db.transaction(async (tx) => {
    const cambio = await reconciliarTags(bibliotecaEncogio ? new Map() : verdadCalibre, tx);
    for (const edicionId of cambio.edicionesTocadas) edicionesAfectadas.add(edicionId);
    if (cambio.edicionesTocadas.length > 0) {
      await tx.update(edicion).set({ actualizado: new Date() })
        .where(inArray(edicion.id, cambio.edicionesTocadas));
    }

    if (absorbidos.length > 0) {
      await tx.insert(calibreEspejo)
        .values(absorbidos.map((a) => ({ ...a, visto: new Date() })))
        .onConflictDoUpdate({
          target: calibreEspejo.calibreBookId,
          set: { huella: sql`excluded.huella`, visto: sql`excluded.visto` }
        });
    }
    if (edicionesAfectadas.size > 0) {
      await (opciones.encolar ?? encolarIndexacionSemantica)([...edicionesAfectadas], tx);
    }
    return cambio;
  });
  resumen.tagsAgregados += cambioTags.agregados;
  resumen.tagsBorrados += cambioTags.borrados;

  /*
    Lo que se borró en Calibre se da de baja acá.

    Antes no: el comentario que había decía que los ebooks son DRM-free y no se
    pierden, así que un ejemplar huérfano quedaba apuntando a un
    `calibre_book_id` muerto y lo único roto era la descarga. Se cambió a
    petición: Calibre es la fuente de verdad de lo DIGITAL, y un libro que se
    borró de ahí no debería seguir figurando en el catálogo.

    **Solo toca ejemplares DIGITALES.** Un físico no vive en Calibre, así que su
    ausencia no significa nada; si de una edición hay epub y papel, se va el epub
    y el papel se queda donde estaba. Eso sale gratis del filtro por `tipo` y no
    hace falta comparar nada más.

    Y se borra el EJEMPLAR, no el libro: la edición se queda, y con ella las
    lecturas, notas y marcas, que cuelgan de `edicion` y no del ejemplar. «Lo
    terminé en marzo» sigue siendo cierto aunque el fichero ya no esté.

    **LO QUE ESTO NO DETECTA, y conviene saberlo:** un libro cuya FILA sigue en
    `metadata.db` pero cuyos ficheros desaparecieron del disco. Para este bucle
    ese libro «existe», así que su ejemplar se conserva —y si no existiera, se
    volvería a crear en la corrida siguiente—. Lo único roto es la descarga, que
    devuelve 404.

    Pasó de verdad: el 06/08/2026, `calibre#2204` («Where Late the Sweet Birds
    Sang», un duplicado de `calibre#25`) estaba en `metadata.db` sin EPUB ni
    portada en disco. La comprobación previa a la importación dijo «0 ausentes» y
    era cierto y engañoso a la vez.

    No se cubre acá a propósito: comprobar la existencia de ~2000 ficheros en
    cada corrida cuesta otras tantas llamadas al sistema sobre un montaje de red,
    y un montaje que se ponga lento a mitad haría parecer que faltan muchos. La
    guarda de la fracción frena una catástrofe, no un tropiezo. El arreglo de ese
    caso es borrar el libro EN CALIBRE, que es donde está de más, y dejar que
    este bloque haga el resto.
  */
  if (bibliotecaEncogio) {
    // Ver `FRACCION_MINIMA_PARA_BAJAS`: esto es casi seguro la biblioteca
    // equivocada, no una limpieza. Las altas y correcciones de arriba ya se
    // hicieron —no destruyen nada—; las bajas se cuentan y no se hacen, y los
    // tags no se tocaron: la reconciliación de arriba ya recibió el mapa vacío.
    resumen.bajasOmitidas += ausentes.length;
    return resumen;
  }

  const edicionesSinEbook = new Set<number>();

  for (const d of ausentes) {
    // Prestado AHORA no se toca: no se le quita de las manos a quien lo tiene, y
    // «Préstamos» quedaría mostrando una deuda de un ejemplar que ya no existe.
    // Es la misma regla que `darDeBajaEjemplar`, y se resuelve solo en cuanto se
    // registre la devolución y vuelva a correr el sync.
    if (d.estado === 'prestado') {
      resumen.bajasOmitidas++;
      continue;
    }

    // Con préstamos se RETIRA, sin ellos se borra. Mismo criterio y mismo
    // motivo que `darDeBajaEjemplar`: quién lo tuvo es un hecho de otras
    // personas, y además `prestamo.ejemplarId` es `restrict`, así que el DELETE
    // fallaría con un error crudo de clave foránea.
    const [{ prestamos } = { prestamos: 0 }] = await db
      .select({ prestamos: sql<number>`count(*)::int` })
      .from(prestamo)
      .where(eq(prestamo.ejemplarId, d.id));

    await db.update(edicion).set({ actualizado: new Date() }).where(eq(edicion.id, d.edicionId));
    if (prestamos === 0) {
      await db.delete(ejemplar).where(eq(ejemplar.id, d.id));
      edicionesSinEbook.add(d.edicionId);
      resumen.borrados++;
    } else {
      await db.update(ejemplar)
        .set({ retiradoEn: new Date(), sitioId: null })
        .where(eq(ejemplar.id, d.id));
      resumen.retirados++;
    }
  }

  /*
    Y se va también su huella del espejo.

    Sin esto, volver a agregar el libro a Calibre no lo daría de alta: el bucle
    de arriba omite por huella, y aunque comprueba además que exista el ejemplar,
    dejar una huella que afirma «esto ya se absorbió» sobre algo que se borró a
    propósito es guardar una mentira. Las huellas de libros que desaparecen sin
    ejemplar —los que la guarda de encogimiento salvó— sí se quedan: son peso
    muerto y no un error.
  */
  const dadosDeBaja = ausentes
    .filter((d) => d.estado !== 'prestado')
    .map((d) => d.calibreBookId!);
  if (dadosDeBaja.length > 0) {
    await db.delete(calibreEspejo).where(inArray(calibreEspejo.calibreBookId, dadosDeBaja));
  }

  /*
    El ebook se fue y con él sus tags.

    Una edición que se quedó sin NINGÚN ejemplar de Calibre ya no tiene quién
    respalde lo que Calibre había puesto, así que se reconcilia contra el
    conjunto vacío. Lo del enriquecimiento y lo del usuario se queda: son de
    ellos, y la edición sigue en pie —puede tenerla en papel—.

    Se mira si queda algún ejemplar de Calibre y no se asume: la edición pudo
    recibir dos libros, y que se borre uno no la deja sin respaldo. Un ejemplar
    RETIRADO por préstamo cuenta como respaldo: su fila sigue ahí, y sus tags
    con ella, hasta que se registre la devolución.

    Si la guarda de encogimiento paró las bajas no se llega hasta acá, y la
    pasada de arriba ya recibió el mapa vacío: una biblioteca mal montada no
    borra tags igual que no borra ejemplares. Las dos mitades de esa promesa
    están en `bibliotecaEncogio`, y no una acá y otra librada al azar.
  */
  if (edicionesSinEbook.size > 0) {
    const conRespaldo = new Set(
      (await db.select({ edicionId: ejemplar.edicionId }).from(ejemplar)
        .where(and(
          inArray(ejemplar.edicionId, [...edicionesSinEbook]),
          isNotNull(ejemplar.calibreBookId)
        ))).map((f) => f.edicionId)
    );
    const huerfanas = new Map(
      [...edicionesSinEbook]
        .filter((id) => !conRespaldo.has(id))
        .map((id) => [id, new Set<string>()])
    );
    // En una transacción por el mismo motivo que la de arriba: el borrado y su
    // reindexación no pueden separarse.
    const cambio = await db.transaction(async (tx) => {
      const hecho = await reconciliarTags(huerfanas, tx);
      if (hecho.edicionesTocadas.length > 0) {
        await (opciones.encolar ?? encolarIndexacionSemantica)(hecho.edicionesTocadas, tx);
      }
      return hecho;
    });
    resumen.tagsBorrados += cambio.borrados;
  }

  return resumen;
}
