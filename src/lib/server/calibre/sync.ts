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
import { and, count, eq, inArray, isNotNull, isNull, ne, sql } from 'drizzle-orm';
import { db } from '../db';
import {
  edicion,
  edicionTag,
  ejemplar,
  prestamo,
  calibreEspejo,
  tag,
  type Ejemplar
} from '../db/schema';
import { encolarIndexacionSemantica } from '../busqueda/cola-indexacion';
import { normalizarIsbn, normalizarTitulo } from '../catalogo/normalizar';
import { resolver, altaLibro } from '../catalogo/resolver';
import { leerLibrosCalibre, type LibroCalibre, type FormatoEjemplar } from './leer-metadata';

export type ResumenSync = {
  leidos: number;
  nuevos: number;
  /** Ya estaban y algún metadato cambió en Calibre. */
  actualizados: number;
  /** Ya estaban y no hubo nada que cambiar. */
  existentes: number;
  enRevision: number;
  /**
   * Cuántos se saltaron por huella, sin consultarlos ni uno por uno.
   *
   * Es un **subconjunto de `existentes`**, no un quinto contador: la suma que
   * da `leidos` sigue siendo nuevos + actualizados + existentes + enRevision.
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
};

/** Cada libro leído cae en exactamente uno de los cuatro primeros contadores. */
export const RESUMEN_VACIO: Omit<ResumenSync, 'leidos'> = {
  nuevos: 0, actualizados: 0, existentes: 0, enRevision: 0, omitidos: 0,
  conflictos: 0, fallidos: 0, borrados: 0, retirados: 0, bajasOmitidas: 0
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
  // Una edición a la que apunta más de un libro de Calibre no tiene un dueño
  // de sus metadatos, y el sync no elige por su cuenta cuál manda.
  //
  // No es hipotético: en la biblioteca real, 20 ediciones reciben dos o tres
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
  if (cuantos > 1) return { edicionId: null, conflictos: 0 };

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
  // centinela '0101-01-01' de Calibre (272 de los 2056 libros) llega como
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

  // Los formatos viven en el ejemplar, no en la edición: añadir un MOBI a un
  // libro que entró como EPUB solo se notaba dando de alta el ejemplar.
  const entrantes = huellaFormatos(libro.formatos);
  const formatosCambian = entrantes !== '' && entrantes !== huellaFormatos(ya.formatos);
  if (formatosCambian) {
    // Se guarda en el orden que fijó `ordenarFormatos` al leer Calibre, no
    // ordenado por nombre: ese orden es el que ofrece la ficha, y el primero
    // es el que recibe quien descarga sin elegir.
    await db.update(ejemplar)
      .set({ formatos: libro.formatos })
      .where(eq(ejemplar.id, ya.id));
  }

  let tagsCambian = false;
  for (const nombre of libro.tags ?? []) {
    const [creado] = await db.insert(tag).values({ nombre })
      .onConflictDoNothing()
      .returning({ id: tag.id });
    const [existente] = creado ? [creado] : await db.select({ id: tag.id }).from(tag)
      .where(eq(tag.nombre, nombre)).limit(1);
    if (!existente) continue;
    const vinculados = await db.insert(edicionTag).values({ edicionId: e.id, tagId: existente.id })
      .onConflictDoNothing()
      .returning({ edicionId: edicionTag.edicionId });
    tagsCambian ||= vinculados.length > 0;
  }

  return {
    edicionId: huboCambiosEdicion || formatosCambian || tagsCambian ? e.id : null,
    conflictos
  };
}

export async function sincronizarCalibre(opciones: {
  rutaLibreria: string;
  propietarioId: number;
  /**
   * Se llama cada `cadaCuantos` libros con el resumen parcial, para que una
   * corrida larga pueda mostrar avance. Se agrupa a propósito: llamarlo por
   * cada libro serían 2056 escrituras extra por corrida.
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
      'Se aborta la sincronización: comprobá que la ruta es correcta y que el volumen está montado.'
    );
  }

  // Dos consultas para toda la biblioteca, en vez de una por libro. Antes el
  // bucle hacía como mínimo 2056 idas y vueltas a Postgres aunque en Calibre
  // no hubiera cambiado absolutamente nada.
  const huellaGuardada = new Map(
    (await db.select().from(calibreEspejo)).map((f) => [f.calibreBookId, f.huella])
  );
  // La huella sola no basta: dice "este libro ya se absorbió", y esa
  // afirmación deja de ser cierta si el ejemplar desaparece por otro camino.
  // Sin esta segunda consulta, un ejemplar borrado a mano dejaría el libro
  // fuera del catálogo para siempre y en silencio.
  const conEjemplar = new Set(
    (await db.select({ id: ejemplar.calibreBookId }).from(ejemplar)
      .where(isNotNull(ejemplar.calibreBookId))).map((f) => f.id)
  );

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

    if (huellaGuardada.get(libro.calibreBookId) === huella && conEjemplar.has(libro.calibreBookId)) {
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
      const r = await resolver(libro);
      const alta = await altaLibro(libro, r);

      if (!alta) {
        // Sin huella a propósito: un libro encolado NO se absorbió. Si se le
        // guardara, resolver el duplicado a mano no serviría de nada — el
        // sync no volvería a mirarlo nunca, porque en Calibre no cambió nada.
        resumen.enRevision++;
      } else {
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
          resumen.conflictos += (await actualizarDesdeCalibre(nuevoEjemplar, libro)).conflictos;
        }
        resumen.nuevos++;
        edicionesAfectadas.add(alta.edicionId);
        absorbidos.push({ calibreBookId: libro.calibreBookId, huella });
      }
    }
  }

  // Las huellas se guardan al final, de una vez, y no libro a libro: en la
  // primera corrida eso serían 2056 escrituras extra. Si la corrida se corta
  // antes de llegar acá no se guarda ninguna y la siguiente rehace el trabajo
  // — más lento, nunca incorrecto, porque el sync es idempotente.
  if (absorbidos.length > 0 || edicionesAfectadas.size > 0) {
    await db.transaction(async (tx) => {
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
    });
  }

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
  const enCalibre = new Set(libros.map((l) => l.calibreBookId));
  const digitales = await db
    .select({ id: ejemplar.id, calibreBookId: ejemplar.calibreBookId, estado: ejemplar.estado })
    .from(ejemplar)
    .where(and(
      eq(ejemplar.tipo, 'digital'),
      isNotNull(ejemplar.calibreBookId),
      isNull(ejemplar.retiradoEn)
    ));
  const ausentes = digitales.filter((d) => !enCalibre.has(d.calibreBookId!));

  if (ausentes.length > 0 && libros.length < digitales.length * FRACCION_MINIMA_PARA_BAJAS) {
    // Ver `FRACCION_MINIMA_PARA_BAJAS`: esto es casi seguro la biblioteca
    // equivocada, no una limpieza. Las altas y correcciones de arriba ya se
    // hicieron —no destruyen nada—; las bajas se cuentan y no se hacen.
    resumen.bajasOmitidas += ausentes.length;
    return resumen;
  }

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

    if (prestamos === 0) {
      await db.delete(ejemplar).where(eq(ejemplar.id, d.id));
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

  return resumen;
}
