import { sql } from 'drizzle-orm';
import { db } from '../db';

export type EjecutorDb = Pick<typeof db, 'execute'>;

export type TrabajoReclamado = {
  edicionId: number;
  version: number;
};

function idsValidos(edicionIds: number[]): number[] {
  return [...new Set(edicionIds.filter((id) => Number.isInteger(id) && id > 0))];
}

export async function encolarIndexacionSemantica(
  edicionIds: number[],
  ejecutor: EjecutorDb = db
): Promise<number> {
  const unicos = idsValidos(edicionIds);
  if (unicos.length === 0) return 0;
  const valores = sql.join(unicos.map((id) => sql`(${id})`), sql`, `);

  const filas = await ejecutor.execute(sql<{ edicionId: number }>`
    insert into trabajo_indexacion_semantica (edicion_id)
    values ${valores}
    on conflict (edicion_id) do update set
      version = trabajo_indexacion_semantica.version + 1,
      intentos = 0,
      proximo_intento = now(),
      ultimo_error = null,
      actualizado = now()
    returning edicion_id as "edicionId"
  `);
  return filas.length;
}

export async function reclamarTrabajosIndexacion(opciones: {
  limite?: number;
  leaseMs?: number;
} = {}): Promise<TrabajoReclamado[]> {
  const limite = opciones.limite ?? 25;
  const leaseMs = opciones.leaseMs ?? 5 * 60_000;

  return db.transaction(async (tx) => {
    const seleccionados = await tx.execute(sql<TrabajoReclamado>`
      select edicion_id as "edicionId", version
      from trabajo_indexacion_semantica
      where proximo_intento <= now()
        and (reservado_hasta is null or reservado_hasta <= now())
      order by edicion_id
      for update skip locked
      limit ${limite}
    `);
    if (seleccionados.length === 0) return [];

    const edicionIds = seleccionados.map(({ edicionId }) => Number(edicionId));
    const listaIds = sql.join(edicionIds.map((id) => sql`${id}`), sql`, `);
    const reclamados = await tx.execute(sql<TrabajoReclamado>`
      update trabajo_indexacion_semantica
      set reservado_hasta = now() + ${leaseMs} * interval '1 millisecond',
          actualizado = now()
      where edicion_id in (${listaIds})
      returning edicion_id as "edicionId", version
    `);
    return reclamados.map(({ edicionId, version }) => ({
      edicionId: Number(edicionId),
      version: Number(version)
    })).sort((a, b) => a.edicionId - b.edicionId);
  });
}
