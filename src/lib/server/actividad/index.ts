import { sql } from 'drizzle-orm';
import { db } from '../db';
import { codificarCursor, descifrarCursor } from './cursor';
import { todasLasRamas, type Filtro } from './ramas';
import type { Evento, TipoEvento } from '../../actividad-tipos';

export type { Evento, TipoEvento } from '../../actividad-tipos';

/**
 * El muro: los hechos de la casa, del más nuevo al más viejo.
 *
 * Un solo punto de entrada para los dos usos porque son la misma pregunta con
 * distinto filtro: el inicio pide `{ limite: 5 }` y `/perfil/[id]` pide
 * `{ usuarioId, limite, cursor }`. Sin `usuarioId`, el muro de la casa; con él,
 * el de esa cuenta.
 */
export async function actividad(
  opciones: { usuarioId?: number; limite: number; cursor?: string | null }
): Promise<{ eventos: Evento[]; cursor: string | null }> {
  const filtro: Filtro = { usuarioId: opciones.usuarioId };
  const union = sql.join(todasLasRamas(filtro), sql` union all `);

  const c = descifrarCursor(opciones.cursor);

  /*
    El orden es (fecha, tipo, ref_id) LAS TRES DESCENDENTES, y no
    `fecha desc, tipo asc, ref_id asc`.

    Es lo que deja escribir el corte del cursor como una comparación de FILA:
    Postgres resuelve `(a,b,c) < (x,y,z)` de una sola vez, pero solo si las tres
    van en la misma dirección. Con direcciones mezcladas habría que desplegarla a
    mano en tres `or` anidados, que es la forma clásica de escribir mal la
    paginación por cursor. La dirección del desempate es arbitraria de todos
    modos: nadie mira un muro esperando que dos hechos del mismo segundo salgan
    en un orden concreto.
  */
  const corte = c === null
    ? sql`true`
    : sql`(ev.fecha, ev.tipo, ev.ref_id) < (${c.fecha.toISOString()}::timestamptz, ${c.tipo}, ${c.refId})`;

  /*
    `ev` trunca la fecha a MILISEGUNDOS, y no es cosmético.

    Postgres guarda `timestamptz` con microsegundos y un `Date` de JavaScript
    solo llega al milisegundo, así que `codificarCursor` emitía una fecha de
    corte MENOR que la del evento real. La comparación de fila dejaba entonces
    fuera todo lo que compartía ese milisegundo —incluidos eventos que todavía no
    se habían mostrado—, y como la página siguiente volvía vacía, `cursor` venía
    null, «Cargar más» desaparecía y el resto del muro quedaba inalcanzable. Pasa
    con cualquier grupo de filas escritas en la misma sentencia: las que rellenó
    la migración `0032`, por ejemplo, comparten marca de tiempo exacta.

    Truncando acá, la fecha que ordena, la que compara el cursor y la que viaja
    en él son la MISMA, y el viaje de ida y vuelta por `Date` es exacto.

    No cuesta ningún índice: el orden y el corte se aplican después del `union
    all`, sobre un resultado que el motor ya tuvo que materializar. Los índices
    de la migración 0033 sirven al filtro por actor de cada rama, que sigue
    tocando la columna cruda.
  */
  const filas = await db.execute(sql`
    with crudo as (${union}),
    ev as (
      select
        date_trunc('milliseconds', fecha) as fecha,
        tipo, actor_id, obra_id, edicion_id, titulo, ref_id, extra
      from crudo
    )
    select
      ev.fecha, ev.tipo, ev.actor_id as "actorId", ev.obra_id as "obraId",
      ev.edicion_id as "edicionId", ev.titulo, ev.ref_id as "refId", ev.extra,
      u.nombre as "actorNombre", u.avatar as "actorAvatar"
    from ev
    join usuario u on u.id = ev.actor_id
    where ${corte}
    order by ev.fecha desc, ev.tipo desc, ev.ref_id desc
    limit ${opciones.limite}
  `);

  const eventos: Evento[] = filas.map((f) => ({
    fecha: new Date(f.fecha as string),
    tipo: f.tipo as TipoEvento,
    actorId: Number(f.actorId),
    actorNombre: String(f.actorNombre),
    actorAvatar: f.actorAvatar === null ? null : String(f.actorAvatar),
    obraId: f.obraId === null ? null : Number(f.obraId),
    edicionId: f.edicionId === null ? null : Number(f.edicionId),
    titulo: f.titulo === null ? null : String(f.titulo),
    refId: String(f.refId),
    extra: (f.extra ?? {}) as Record<string, unknown>
  }));

  /*
    Se ofrece cursor solo si la página vino LLENA.

    Una página corta significa que no hay más, y devolver un cursor igual
    obligaría a la pantalla a pedir una página vacía para descubrirlo. Con esto,
    `cursor === null` es «se acabó» y es lo que esconde «Cargar más».
  */
  const ultimo = eventos.at(-1);
  const cursor = ultimo && eventos.length === opciones.limite ? codificarCursor(ultimo) : null;

  return { eventos, cursor };
}
