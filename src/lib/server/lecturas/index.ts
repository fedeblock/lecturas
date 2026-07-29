import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { db } from '../db';
import { lectura, type EstadoLectura, type Lectura } from '../db/schema';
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
 * Marca el estado de lectura. Reutiliza la lectura abierta si la hay; si la
 * última está cerrada y el nuevo estado la reabre, empieza una relectura.
 */
export async function marcarEstado(
  usuarioId: number, edicionId: number, estado: EstadoLectura
): Promise<Lectura> {
  const abierta = await lecturaAbierta(usuarioId, edicionId);
  const cierra = CERRADOS.includes(estado);
  const ahora = new Date();

  if (abierta) {
    const [actualizada] = await db.update(lectura).set({
      estado,
      inicio: abierta.inicio ?? (estado === 'leyendo' || cierra ? ahora : null),
      fin: cierra ? ahora : null,
      progresoPct: estado === 'terminado' ? 100 : abierta.progresoPct
    }).where(eq(lectura.id, abierta.id)).returning();
    return actualizada;
  }

  // Idempotencia: si no hay lectura abierta, el estado cierra una,
  // y la más reciente ya está en ese estado, devolverla sin crear una nueva.
  if (cierra) {
    const [ultima] = await db.select().from(lectura)
      .where(and(eq(lectura.usuarioId, usuarioId), eq(lectura.edicionId, edicionId)))
      .orderBy(desc(lectura.id))
      .limit(1);
    if (ultima && ultima.estado === estado) {
      return ultima;
    }
  }

  const [nueva] = await db.insert(lectura).values({
    usuarioId, edicionId, estado,
    inicio: estado === 'pendiente' ? null : ahora,
    fin: cierra ? ahora : null,
    progresoPct: estado === 'terminado' ? 100 : 0
  }).returning();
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
 * Pone (o quita, con `null`) la valoración de la última lectura propia sobre
 * una edición.
 *
 * Se valora la ÚLTIMA lectura y no la abierta a propósito: lo normal es
 * puntuar un libro justo después de terminarlo, y terminarlo es precisamente
 * lo que cierra la lectura. Si una relectura empieza después, la valoración
 * nueva va sobre esa relectura y la anterior queda con la suya — que es lo
 * correcto: son dos vueltas distintas, y a veces se opina distinto.
 *
 * El rango 1–5 se valida acá además de en el CHECK de la base. El CHECK es la
 * red que impide datos incoherentes; esta comprobación es la que produce un
 * mensaje en español en vez de un error crudo de Postgres.
 */
export async function valorar(
  usuarioId: number, edicionId: number, valoracion: number | null
): Promise<Lectura> {
  if (valoracion !== null && (!Number.isInteger(valoracion) || valoracion < 1 || valoracion > 5)) {
    throw new Error('La valoración va de 1 a 5.');
  }

  const ultima = await ultimaLectura(usuarioId, edicionId);
  if (!ultima) throw new Error('Marcá primero tu estado de lectura para poder valorar.');

  // El `usuarioId` en el WHERE es la misma acotación por propiedad que usa
  // `actualizarProgreso`: aunque `ultimaLectura` ya filtró por usuario, la
  // escritura no se apoya en eso.
  const [actualizada] = await db.update(lectura)
    .set({ valoracion })
    .where(and(eq(lectura.id, ultima.id), eq(lectura.usuarioId, usuarioId)))
    .returning();

  if (!actualizada) throw new Error('Esa lectura no es tuya.');
  return actualizada;
}

/**
 * Un libro de la lista «mis lecturas»: la misma forma que devuelve
 * `buscarTexto`, más los tres datos que aporta la lectura. Así la tarjeta de
 * resultado sigue siendo una sola en toda la aplicación.
 */
export type LibroLeido = ResultadoBusqueda & {
  estado: EstadoLectura;
  progresoPct: number;
  valoracion: number | null;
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
    l.edicion_id, l.estado, l.progreso_pct, l.valoracion, l.id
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
      ultima.progreso_pct                         as "progresoPct",
      ultima.valoracion                           as valoracion
    from ultima
    join edicion e on e.id = ultima.edicion_id
    left join obra_autor oa on oa.obra_id = e.obra_id
    left join autor a on a.id = oa.autor_id
    left join ejemplar ej on ej.edicion_id = e.id
    where ultima.estado = ${estado}
    group by e.id, ultima.estado, ultima.progreso_pct, ultima.valoracion, ultima.id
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
    valoracion: f.valoracion === null ? null : Number(f.valoracion),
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
