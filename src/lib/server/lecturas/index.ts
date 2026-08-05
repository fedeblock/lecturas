import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { db } from '../db';
import { lectura, nota, type EstadoLectura, type Lectura } from '../db/schema';
import type { ResultadoBusqueda } from '../busqueda/texto';

const CERRADOS: EstadoLectura[] = ['terminado', 'abandonado'];

/** La lectura en curso de un usuario sobre una edición, si existe. */
export async function lecturaAbierta(usuarioId: number, edicionId: number): Promise<Lectura | null> {
  const [fila] = await db.select().from(lectura)
    .where(and(eq(lectura.usuarioId, usuarioId), eq(lectura.edicionId, edicionId), isNull(lectura.fin)))
    .orderBy(desc(lectura.id))
    .limit(1);
  return fila ?? null;
}

/**
 * La ÚLTIMA lectura de un usuario sobre una edición, esté abierta o cerrada.
 *
 * No es lo mismo que `lecturaAbierta`, y la diferencia importa: marcar un
 * libro como "terminado" escribe `fin`, así que a partir de ese momento
 * `lecturaAbierta` devuelve null. Para "en qué estado tengo yo este libro" y
 * para la valoración hay que mirar la última, o un libro terminado se ve
 * exactamente igual que uno que nunca se tocó.
 */
export async function ultimaLectura(usuarioId: number, edicionId: number): Promise<Lectura | null> {
  const [fila] = await db.select().from(lectura)
    .where(and(eq(lectura.usuarioId, usuarioId), eq(lectura.edicionId, edicionId)))
    .orderBy(desc(lectura.id))
    .limit(1);
  return fila ?? null;
}

/**
 * Marca el estado de lectura CORRIGIENDO la lectura vigente. Nunca bifurca.
 *
 * Los tres botones de «Tu lectura» son un selector de estado —tienen
 * `aria-pressed` y aspecto de segmentado—, y esto es lo que la gente cree que
 * hacen: decir en qué estado tengo yo este libro. Empezar otra vuelta es un
 * acto distinto y tiene su propia puerta, `releer`.
 *
 * **Antes bifurcaba, y duplicó lecturas en producción dos veces.** Si la última
 * lectura estaba cerrada y se pedía otro estado, se insertaba una fila nueva:
 * `terminado` → `leyendo` → `terminado` dejaba DOS filas «terminado» del mismo
 * libro, «Terminado este año» lo contaba dos veces y la valoración se iba a una
 * de las dos. El arreglo de julio cerró el camino en la ficha y no tocó esta
 * función, así que volvió por las otras dos puertas —las notas y el lector—.
 * Por eso ahora la regla vive acá, donde entran los tres.
 *
 * La idempotencia que antes era una guarda aparte es ahora un caso particular
 * de «actualizá la última»: `fin: ultima.fin ?? ahora` no mueve la fecha de una
 * lectura ya cerrada, lo que además protege la que se corrigió con `fijarFin`.
 *
 * **NO TOCA `progresoPct` NI BORRA `inicio`.** Los tocaba, y los tres caminos
 * destruían dato que nadie podía reponer: a «pendiente» ponía el progreso en 0 y
 * el inicio en `null`; a «terminado» pisaba el progreso con 100; y volver de
 * «terminado» a «leyendo» bajaba ese 100 a 0. Apretar «Terminado» sin querer y
 * corregirse dejaba la lectura en cero, no en el 42 % en que iba.
 *
 * La regla que reemplaza a las tres: el progreso lo mueven quienes lo MIDEN
 * —`actualizarProgreso`, `actualizarProgresoPorPagina`, `guardarPosicion` del
 * lector— y el estado dice en qué estado está. Dos hechos, dos columnas, y
 * ninguna función escribe la del otro.
 *
 * Un libro terminado se MUESTRA al 100 %; no se guarda al 100 %. Hoy ninguna
 * pantalla dibuja el progreso de un terminado —las cuatro apariciones están
 * acotadas a `leyendo` o a `abandonado`—, así que la regla no cuesta una línea;
 * queda escrita por si mañana alguna las suelta.
 *
 * Y `inicio` se conserva al volver a «Pendiente». Una lectura pendiente con
 * inicio no es incoherente: dice «lo empecé y lo dejé para después», que es
 * cierto. Borrarlo hacía que volver a «Leyendo» estrenara la fecha de hoy, que
 * es una mentira sobre cuándo empezaste el libro.
 */
export async function marcarEstado(
  usuarioId: number, edicionId: number, estado: EstadoLectura
): Promise<Lectura> {
  const ultima = await ultimaLectura(usuarioId, edicionId);
  const cierra = CERRADOS.includes(estado);
  const ahora = new Date();

  if (ultima) {
    const [actualizada] = await db.update(lectura).set({
      estado,
      // Se estrena si la lectura venía sin él; nunca se borra.
      inicio: ultima.inicio ?? (estado === 'pendiente' ? null : ahora),
      fin: cierra ? (ultima.fin ?? ahora) : null,
      // `actualizada` es la fecha del HECHO «cambió de estado», y es lo que le
      // da un renglón al muro de actividad. `creada` no se toca.
      actualizada: ahora
    }).where(and(eq(lectura.id, ultima.id), eq(lectura.usuarioId, usuarioId))).returning();
    return actualizada;
  }

  // Una lectura nueva sí arranca con progreso 0 — es el default de la columna y
  // no hay nada que conservar. Lo que ya no hace es nacer con 100 por marcarse
  // «terminado»: el 100 de un terminado se muestra, no se guarda.
  const [nueva] = await traducirChoque(() => db.insert(lectura).values({
    usuarioId, edicionId, estado,
    inicio: estado === 'pendiente' ? null : ahora,
    fin: cierra ? ahora : null
  }).returning());
  return nueva;
}

/**
 * Traduce el choque contra `lectura_abierta_uq` a una frase en castellano.
 *
 * El índice es la red que atrapa lo que ninguna comprobación previa puede: dos
 * envíos a la vez sobre un libro sin estado leen los dos «no hay lectura» y los
 * dos insertan. Sin esto, esa carrera —rara pero real— le llega a la persona
 * como `duplicate key value violates unique constraint`, en inglés y hablando de
 * índices, en un producto que está entero en castellano.
 *
 * Va acá y no en cada ruta porque las tres puertas pasan por este módulo.
 */
async function traducirChoque<T>(escribir: () => Promise<T>): Promise<T> {
  try {
    return await escribir();
  } catch (e) {
    const codigo = (e as { cause?: { code?: string }; code?: string })?.cause?.code
      ?? (e as { code?: string })?.code;
    if (codigo === '23505') throw new Error('Ya tenés una lectura abierta de este libro.');
    throw e;
  }
}

/**
 * Empieza otra vuelta: una lectura nueva sobre un libro ya leído.
 *
 * Es la ÚNICA puerta que inserta una segunda lectura de la misma edición, y es
 * deliberadamente explícita. Releer un libro es una lectura nueva —por eso
 * `lectura` no tiene unicidad sobre (usuario, edición)—, pero equivocarse
 * apretando un botón no lo es, y durante mucho tiempo las dos cosas entraban
 * por el mismo lugar.
 */
export async function releer(usuarioId: number, edicionId: number): Promise<Lectura> {
  const ultima = await ultimaLectura(usuarioId, edicionId);
  if (!ultima) throw new Error('Marcá primero tu estado de lectura para poder releerlo.');
  if (ultima.fin === null) throw new Error('Ya tenés una lectura abierta de este libro.');

  const [nueva] = await traducirChoque(() => db.insert(lectura).values({
    usuarioId, edicionId, estado: 'leyendo',
    inicio: new Date(), fin: null, progresoPct: 0
  }).returning());
  return nueva;
}

export async function actualizarProgreso(lecturaId: number, usuarioId: number, pct: number) {
  if (!Number.isInteger(pct) || pct < 0 || pct > 100) {
    throw new Error('El progreso debe ser un entero entre 0 y 100.');
  }
  const resultado = await db.update(lectura)
    .set({ progresoPct: pct })
    .where(and(eq(lectura.id, lecturaId), eq(lectura.usuarioId, usuarioId)))
    .returning({ id: lectura.id });

  if (resultado.length === 0) throw new Error('Esa lectura no es tuya.');
}

/**
 * Un libro de la lista «mis lecturas»: la misma forma que devuelve
 * `buscarTexto`, más los tres datos que aporta la lectura. Así la tarjeta de
 * resultado sigue siendo una sola en toda la aplicación.
 */
export type LibroLeido = ResultadoBusqueda & {
  estado: EstadoLectura;
  progresoPct: number;
  /**
   * Las páginas de la edición, para que `Progreso` diga la página real en vez
   * del porcentaje. Hoy es null en las 1825 ediciones —Calibre no lo trae— y
   * el componente cae al porcentaje; cuando el importador CSV lo llene, la
   * pantalla mejora sola.
   */
  paginas: number | null;
  editorial: string | null;
};

/**
 * La ÚLTIMA lectura de cada edición, por usuario.
 *
 * `lectura` no tiene unicidad sobre (usuario, edición) a propósito: releer un
 * libro es una lectura nueva. Sin quedarse con la última, un libro releído
 * aparecería dos veces en la lista, y uno en relectura saldría a la vez en
 * «Leyendo» y en «Terminado».
 *
 * `distinct on` es de Postgres y hace exactamente eso en una pasada: con el
 * `order by` de abajo se queda con la fila de mayor `id` —la más reciente— de
 * cada edición.
 */
const ULTIMA_POR_EDICION = (usuarioId: number) => sql`
  select distinct on (l.edicion_id)
    l.edicion_id, l.estado, l.progreso_pct, l.id
  from lectura l
  where l.usuario_id = ${usuarioId}
  order by l.edicion_id, l.id desc
`;

export async function misLecturas(
  usuarioId: number, estado: EstadoLectura
): Promise<LibroLeido[]> {
  const filas = await db.execute(sql`
    with ultima as (${ULTIMA_POR_EDICION(usuarioId)})
    select
      e.id                                        as "edicionId",
      e.obra_id                                   as "obraId",
      e.titulo                                    as titulo,
      e.idioma                                    as idioma,
      e.anio                                      as anio,
      e.paginas                                   as paginas,
      e.editorial                                 as editorial,
      coalesce(string_agg(distinct a.nombre, ', '), '') as autores,
      bool_or(ej.tipo = 'fisico')                 as "tieneFisico",
      bool_or(ej.tipo = 'digital')                as "tieneDigital",
      (e.portada_ruta is not null or e.portada_externa_ruta is not null) as "tienePortada",
      ultima.estado                               as estado,
      ultima.progreso_pct                         as "progresoPct"
    from ultima
    join edicion e on e.id = ultima.edicion_id
    left join obra_autor oa on oa.obra_id = e.obra_id
    left join autor a on a.id = oa.autor_id
    left join ejemplar ej on ej.edicion_id = e.id
    where ultima.estado = ${estado}
    group by e.id, ultima.estado, ultima.progreso_pct, ultima.id
    order by ultima.id desc
  `);

  return filas.map((f) => ({
    edicionId: Number(f.edicionId),
    obraId: Number(f.obraId),
    titulo: String(f.titulo),
    idioma: String(f.idioma),
    autores: String(f.autores ?? ''),
    anio: f.anio === null ? null : Number(f.anio),
    // Esta lista no ordena por relevancia sino por cuándo se leyó.
    puntuacion: 0,
    tieneFisico: f.tieneFisico === true,
    tieneDigital: f.tieneDigital === true,
    tienePortada: f.tienePortada === true,
    estado: f.estado as EstadoLectura,
    progresoPct: Number(f.progresoPct ?? 0),
    paginas: f.paginas === null ? null : Number(f.paginas),
    editorial: f.editorial === null ? null : String(f.editorial)
  }));
}

/**
 * Cuántos libros hay en cada estado. Los cuatro van siempre, en cero si hace
 * falta: la pantalla dibuja los cuatro contadores, y un estado ausente del
 * objeto saldría como «undefined».
 */
export async function conteoPorEstado(usuarioId: number): Promise<Record<EstadoLectura, number>> {
  const filas = await db.execute(sql`
    with ultima as (${ULTIMA_POR_EDICION(usuarioId)})
    select estado, count(*) as n from ultima group by estado
  `);

  const conteo: Record<EstadoLectura, number> = {
    leyendo: 0, pendiente: 0, terminado: 0, abandonado: 0
  };
  for (const f of filas) conteo[f.estado as EstadoLectura] = Number(f.n);
  return conteo;
}

/** Una vuelta de alguien sobre un libro, para la sección «Quién lo leyó». */
export type VueltaDeObra = {
  lecturaId: number;
  usuarioId: number;
  nombre: string;
  avatar: string | null;
  edicionId: number;
  edicionTitulo: string;
  idioma: string;
  estado: EstadoLectura;
  inicio: Date | null;
  fin: Date | null;
  progresoPct: number;
  /** El puntaje de SU reseña de la obra, o null si no reseñó. */
  puntaje: number | null;
  /**
   * Cuántas notas se llevaría por delante borrar esta vuelta.
   *
   * `nota.lectura_id` es `cascade`, así que las notas mueren con la lectura. La
   * cifra viaja para que la `×` de la línea sepa si tiene algo que avisar: sin
   * notas borra de un clic, con notas se convierte en una confirmación que dice
   * cuántas. Es el mismo criterio que «Quitar mi estado».
   */
  notas: number;
};

/**
 * Quién leyó esta obra, y cuántas vueltas le dio cada uno.
 *
 * **Una línea por VUELTA y no por persona.** Releer es una lectura nueva —por eso
 * `lectura` no tiene unicidad sobre (usuario, edición)— y esa es justamente la
 * información que no aparecía en ninguna pantalla: hasta ahora la ficha mostraba
 * el último estado de UNA persona y nada más.
 *
 * Junta TODAS LAS EDICIONES de la obra, y por eso el join pasa por `edicion` en
 * vez de recibir un `edicionId`. La página es de la obra y la pregunta que se
 * hace en una casa es «¿alguien lo leyó?», no «¿alguien leyó la de Alianza?». La
 * edición viaja igual, para que la pantalla pueda nombrarla cuando la obra tiene
 * más de una.
 *
 * El puntaje sale de `resena`, que es por OBRA, así que una persona con dos
 * vueltas muestra el mismo en las dos. Es correcto y además es lo que enseña que
 * la reseña es del libro y no de la vuelta.
 *
 * `pendiente` queda fuera: no es haber leído nada, y la sección se llama «Quién
 * lo leyó».
 *
 * Las columnas de `usuario` van proyectadas de a una y nunca la fila entera, por
 * el motivo de siempre — esa trae el hash de la contraseña, y lo que devuelve un
 * `load` termina serializado en el HTML.
 */
export async function lecturasDeObra(obraId: number): Promise<VueltaDeObra[]> {
  const filas = await db.execute(sql`
    select
      l.id           as "lecturaId",
      l.usuario_id   as "usuarioId",
      u.nombre       as nombre,
      u.avatar       as avatar,
      e.id           as "edicionId",
      e.titulo       as "edicionTitulo",
      e.idioma       as idioma,
      l.estado       as estado,
      l.inicio       as inicio,
      l.fin          as fin,
      l.progreso_pct as "progresoPct",
      r.puntaje      as puntaje,
      (select count(*)::int from nota n where n.lectura_id = l.id) as notas
    from lectura l
    join edicion e on e.id = l.edicion_id
    join usuario u on u.id = l.usuario_id
    left join resena r on r.obra_id = e.obra_id and r.usuario_id = l.usuario_id
    where e.obra_id = ${obraId}
      and l.estado <> 'pendiente'
    -- Las abiertas primero: quién lo está leyendo AHORA es lo más vivo de la
    -- lista. Dentro de cada grupo, por la fecha más reciente que tenga la fila.
    order by (l.fin is null) desc, coalesce(l.fin, l.inicio) desc nulls last, l.id desc
  `);

  return filas.map((f) => ({
    lecturaId: Number(f.lecturaId),
    usuarioId: Number(f.usuarioId),
    nombre: String(f.nombre),
    avatar: f.avatar === null ? null : String(f.avatar),
    edicionId: Number(f.edicionId),
    edicionTitulo: String(f.edicionTitulo),
    idioma: String(f.idioma),
    estado: f.estado as EstadoLectura,
    inicio: f.inicio === null ? null : new Date(f.inicio as string),
    fin: f.fin === null ? null : new Date(f.fin as string),
    progresoPct: Number(f.progresoPct ?? 0),
    puntaje: f.puntaje === null ? null : Number(f.puntaje),
    notas: Number(f.notas ?? 0)
  }));
}

/**
 * Borra UNA vuelta, la que sea, y no solo la última.
 *
 * Es la diferencia con `quitarEstado`, que borra la última y por eso solo sirve
 * para deshacer lo recién hecho. Desde «Quién lo leyó» se ve el historial
 * entero, y ahí lo que se quiere borrar puede ser la vuelta de 2024 y no la de
 * ahora — una relectura apuntada por error, por ejemplo.
 *
 * El `usuarioId` en el WHERE es la guarda, la misma que en `marcarVista` y en
 * `borrarResena`: sin él, un `lecturaId` ajeno en el formulario borraría la
 * lectura de otra persona, y en «Quién lo leyó» los ids ajenos están A LA VISTA.
 * Acá esa guarda no es teoría.
 *
 * Devuelve cuántas notas se llevó. `nota.lectura_id` es `cascade`, así que se van
 * con ella, y la pantalla lo avisa ANTES de llamar acá cuando hay alguna: no se
 * destruye trabajo humano en silencio.
 */
export async function borrarVuelta(
  usuarioId: number, lecturaId: number
): Promise<{ notas: number }> {
  const [{ notas } = { notas: 0 }] = await db
    .select({ notas: sql<number>`count(*)::int` })
    .from(nota).where(eq(nota.lecturaId, lecturaId));

  const borradas = await db.delete(lectura)
    .where(and(eq(lectura.id, lecturaId), eq(lectura.usuarioId, usuarioId)))
    .returning({ id: lectura.id });

  // No se distingue «no existe» de «no es tuya»: desde la pantalla las dos son
  // lo mismo, la vuelta ya no está.
  if (borradas.length === 0) throw new Error('Esa lectura no es tuya.');

  return { notas };
}

/**
 * Quita el estado de lectura: el libro vuelve a no tener ninguno.
 *
 * Hacía falta y no existía. Los cuatro estados son cuatro botones sin apagado, así
 * que un clic equivocado no tenía vuelta atrás — y el atajo que quedaba (apretar
 * otro estado) creaba una relectura sin querer. Ver el aviso de `marcarEstado`.
 *
 * Borra la ÚLTIMA lectura, no todas: si hubo relecturas de verdad, deshacer la última
 * deja la anterior como la vigente, que es lo que significa deshacer.
 *
 * `nota.lectura_id` es `onDelete: 'cascade'`, así que las notas de esa lectura se van
 * con ella. Por eso la función DEVUELVE cuántas notas se lleva y la pantalla lo avisa
 * antes de llamarla: no se destruye trabajo humano en silencio.
 *
 * Ya NO se lleva la valoración, que devolvía junto con las notas: vive en `resena`,
 * que cuelga del usuario y de la obra y no de esta lectura. Es una mejora y no una
 * pérdida — haber puntuado un libro sigue siendo cierto después de sacarlo del
 * estante, y era raro que deshacer un clic en «Terminado» borrara la opinión.
 */
export async function quitarEstado(
  usuarioId: number, edicionId: number
): Promise<{ notas: number }> {
  const ultima = await ultimaLectura(usuarioId, edicionId);
  if (!ultima) throw new Error('No tenés ningún estado en este libro.');

  const [{ notas } = { notas: 0 }] = await db
    .select({ notas: sql<number>`count(*)::int` })
    .from(nota).where(eq(nota.lecturaId, ultima.id));

  // El `usuarioId` en el WHERE y no solo en la lectura leída: la escritura no se
  // apoya en una comprobación anterior, igual que en `actualizarProgreso`.
  const borradas = await db.delete(lectura)
    .where(and(eq(lectura.id, ultima.id), eq(lectura.usuarioId, usuarioId)))
    .returning({ id: lectura.id });
  if (borradas.length === 0) throw new Error('Esa lectura no es tuya.');

  return { notas };
}

/**
 * Cambia la fecha en que se terminó (o abandonó) un libro.
 *
 * `marcarEstado` escribe la de hoy, que es lo correcto por defecto y falso muy a
 * menudo: se cargan libros leídos hace años. Solo se puede sobre una lectura CERRADA
 * —una abierta no tiene fin que corregir— y no se acepta el futuro, que sería un dato
 * imposible y ensuciaría «Terminado este año».
 */
export async function fijarFin(
  usuarioId: number, edicionId: number, fin: Date
): Promise<Lectura> {
  if (Number.isNaN(fin.getTime())) throw new Error('Esa fecha no se entiende.');
  // Se compara contra el final del día de hoy: quien marca «hoy» a las 23:50 en otra
  // zona no tiene por qué recibir un «está en el futuro».
  const finDeHoy = new Date();
  finDeHoy.setHours(23, 59, 59, 999);
  if (fin > finDeHoy) throw new Error('Esa fecha está en el futuro.');

  const ultima = await ultimaLectura(usuarioId, edicionId);
  if (!ultima) throw new Error('Marcá primero tu estado de lectura.');
  if (ultima.fin === null) throw new Error('Este libro no está terminado ni abandonado.');

  // `inicio` se corrige con él si quedaría después del fin: una lectura que empieza
  // después de terminar es un dato incoherente, y pasa al poner una fecha vieja en un
  // libro marcado hoy.
  const inicio = ultima.inicio && ultima.inicio > fin ? fin : ultima.inicio;

  const [actualizada] = await db.update(lectura)
    .set({ fin, inicio })
    .where(and(eq(lectura.id, ultima.id), eq(lectura.usuarioId, usuarioId)))
    .returning();
  if (!actualizada) throw new Error('Esa lectura no es tuya.');
  return actualizada;
}

/**
 * El progreso a partir de la PÁGINA en la que va, no del porcentaje.
 *
 * Es como lo cuenta cualquiera que tiene el libro en la mano —«voy en la 240»— y como
 * lo rotula el kit. Lo que se guarda sigue siendo el porcentaje: `progreso_pct` es la
 * columna, y con ella se dibuja la raya.
 *
 * Necesita saber el total, así que solo se ofrece cuando `edicion.paginas` está. Hoy
 * está vacío en casi todas las ediciones porque Calibre no lo trae; se completa
 * editando la ficha del libro.
 */
export async function actualizarProgresoPorPagina(
  lecturaId: number, usuarioId: number, pagina: number, total: number
) {
  if (!Number.isInteger(total) || total <= 0) {
    throw new Error('Esta edición no tiene el total de páginas: ponelo en la ficha.');
  }
  if (!Number.isInteger(pagina) || pagina < 0) {
    throw new Error('La página tiene que ser un número.');
  }
  if (pagina > total) throw new Error(`Esta edición tiene ${total} páginas.`);

  // Redondeo hacia arriba a partir de la primera página leída: quien va en la 1 de 400
  // no va al 0 %. Y la última página es 100 exacto, sin depender del redondeo.
  const pct = pagina === 0 ? 0 : pagina >= total ? 100 : Math.max(1, Math.round((pagina / total) * 100));
  await actualizarProgreso(lecturaId, usuarioId, pct);
  return pct;
}
