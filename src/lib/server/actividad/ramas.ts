import { sql, type SQL } from 'drizzle-orm';

/** A quién se acota el muro. Vacío es la casa entera. */
export type Filtro = { usuarioId?: number };

/**
 * El filtro por actor, EN CADA RAMA y no una vez al final.
 *
 * Por rama porque cada una tiene su propia columna de actor —`usuario_id`,
 * `propietario_id`, `agregado_por`— y porque es lo que deja que los índices
 * compuestos `(actor, fecha)` de la migración 0033 sirvan de algo: filtrar
 * después del UNION obliga al motor a construir el muro entero para descartarlo.
 */
export function porActor(columna: SQL, filtro: Filtro): SQL {
  return filtro.usuarioId === undefined ? sql`true` : sql`${columna} = ${filtro.usuarioId}`;
}

/**
 * LA FORMA QUE TODA RAMA DEBE PROYECTAR, en este orden:
 *
 *   fecha, tipo, actor_id, obra_id, edicion_id, titulo, ref_id, extra
 *
 * Ocho columnas, siempre las ocho, siempre en el mismo orden: un `UNION ALL` las
 * une por POSICIÓN y no por nombre, así que una rama que se saltee una columna
 * no falla — mete el dato en el sitio de otro. Los `::` explícitos están por lo
 * mismo: sin ellos, una rama con `null` pelado hace que Postgres infiera el tipo
 * de la primera rama y las demás choquen.
 */

export function ramaResena(filtro: Filtro): SQL {
  return sql`
    select
      r.creada                                as fecha,
      'resena'                                as tipo,
      r.usuario_id                            as actor_id,
      r.obra_id                               as obra_id,
      null::int                               as edicion_id,
      o.titulo_canonico                       as titulo,
      r.id::text                              as ref_id,
      jsonb_build_object('puntaje', r.puntaje) as extra
    from resena r
    join obra o on o.id = r.obra_id
    where ${porActor(sql`r.usuario_id`, filtro)}
  `;
}

/** Todas las ramas del muro, en el orden en que se leen mejor. */
export function todasLasRamas(filtro: Filtro): SQL[] {
  return [ramaResena(filtro)];
}
