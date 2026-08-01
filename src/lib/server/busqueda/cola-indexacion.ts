import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { db } from '../db';

export type EjecutorDb = Pick<typeof db, 'execute'>;

export type EjecutorFenceIndexacion = Pick<
  typeof db,
  'delete' | 'execute' | 'insert' | 'update'
>;

export type TrabajoReclamado = {
  edicionId: number;
  version: number;
  tokenReclamacion: string;
};

type TrabajoPendiente = Pick<TrabajoReclamado, 'edicionId' | 'version'>;

function idsValidos(edicionIds: number[]): number[] {
  return [...new Set(edicionIds.filter((id) => Number.isInteger(id) && id > 0))];
}

function trabajosValidos(trabajos: TrabajoReclamado[]): TrabajoReclamado[] {
  const unicos = new Map<string, TrabajoReclamado>();
  for (const trabajo of trabajos) {
    if (!Number.isInteger(trabajo.edicionId) || trabajo.edicionId <= 0
      || !Number.isInteger(trabajo.version) || trabajo.version <= 0
      || typeof trabajo.tokenReclamacion !== 'string' || !trabajo.tokenReclamacion) continue;
    unicos.set(`${trabajo.edicionId}:${trabajo.version}:${trabajo.tokenReclamacion}`, trabajo);
  }
  return [...unicos.values()];
}

function valoresTrabajos(trabajos: TrabajoReclamado[]) {
  return sql.join(
    trabajos.map(({ edicionId, version, tokenReclamacion }) =>
      sql`(${edicionId}::integer, ${version}::integer, ${tokenReclamacion}::text)`),
    sql`, `
  );
}

type ConfirmacionTrabajos<T> = {
  completados: number;
  resultado: T;
};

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
  const tokenReclamacion = randomUUID();

  return db.transaction(async (tx) => {
    const seleccionados = await tx.execute(sql<TrabajoPendiente>`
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
          token_reclamacion = ${tokenReclamacion},
          actualizado = now()
      where edicion_id in (${listaIds})
      returning edicion_id as "edicionId", version,
        token_reclamacion as "tokenReclamacion"
    `);
    return reclamados.map(({ edicionId, version, tokenReclamacion }) => ({
      edicionId: Number(edicionId),
      version: Number(version),
      tokenReclamacion: String(tokenReclamacion)
    })).sort((a, b) => a.edicionId - b.edicionId);
  });
}

export async function completarTrabajosIndexacion(
  trabajos: TrabajoReclamado[]
): Promise<number> {
  const validos = trabajosValidos(trabajos);
  if (validos.length === 0) return 0;

  const { completados } = await confirmarTrabajosIndexacion(
    validos,
    async () => undefined
  );
  return completados;
}

export async function confirmarTrabajosIndexacion<T>(
  trabajos: TrabajoReclamado[],
  persistir: (
    ejecutor: EjecutorFenceIndexacion,
    trabajosVigentes: TrabajoReclamado[]
  ) => Promise<T>
): Promise<ConfirmacionTrabajos<T>> {
  const validos = trabajosValidos(trabajos);
  const valores = validos.length > 0 ? valoresTrabajos(validos) : null;

  return db.transaction(async (tx) => {
    const filasVigentes = valores
      ? await tx.execute(sql<TrabajoReclamado>`
          select trabajo.edicion_id as "edicionId", trabajo.version,
            trabajo.token_reclamacion as "tokenReclamacion"
          from trabajo_indexacion_semantica as trabajo
          inner join (values ${valores})
            as reclamado(edicion_id, version, token_reclamacion)
            on trabajo.edicion_id = reclamado.edicion_id
            and trabajo.version = reclamado.version
            and trabajo.token_reclamacion = reclamado.token_reclamacion
          where trabajo.reservado_hasta > now()
          for update of trabajo
        `)
      : [];
    const trabajosVigentes = filasVigentes.map(({ edicionId, version, tokenReclamacion }) => ({
      edicionId: Number(edicionId),
      version: Number(version),
      tokenReclamacion: String(tokenReclamacion)
    }));
    const resultado = await persistir(tx, trabajosVigentes);
    const valoresVigentes = trabajosVigentes.length > 0
      ? valoresTrabajos(trabajosVigentes)
      : null;
    const eliminados = valoresVigentes
      ? await tx.execute(sql<{ edicionId: number }>`
          delete from trabajo_indexacion_semantica
          where (edicion_id, version, token_reclamacion) in (${valoresVigentes})
          returning edicion_id as "edicionId"
        `)
      : [];

    if (valores) {
      await tx.execute(sql`
        update trabajo_indexacion_semantica as trabajo
        set reservado_hasta = null,
            token_reclamacion = null,
            proximo_intento = now(),
            actualizado = now()
        from (values ${valores}) as reclamado(edicion_id, version, token_reclamacion)
        where trabajo.edicion_id = reclamado.edicion_id
          and trabajo.version > reclamado.version
          and trabajo.token_reclamacion = reclamado.token_reclamacion
          and trabajo.reservado_hasta > now()
      `);
    }
    return { completados: eliminados.length, resultado };
  });
}

export async function reintentarTrabajosIndexacion(
  trabajos: TrabajoReclamado[],
  error: unknown
): Promise<number> {
  const validos = trabajosValidos(trabajos);
  if (validos.length === 0) return 0;
  const valores = valoresTrabajos(validos);
  const ultimoError = (error instanceof Error ? error.message : String(error)).slice(0, 500);

  return db.transaction(async (tx) => {
    const actualizados = await tx.execute(sql<{ edicionId: number }>`
      update trabajo_indexacion_semantica as trabajo
      set intentos = trabajo.intentos + 1,
          proximo_intento = now()
            + least(86400000, 60000 * power(2, trabajo.intentos)) * interval '1 millisecond',
          reservado_hasta = null,
          token_reclamacion = null,
          ultimo_error = ${ultimoError},
          actualizado = now()
      from (values ${valores}) as reclamado(edicion_id, version, token_reclamacion)
      where trabajo.edicion_id = reclamado.edicion_id
        and trabajo.version = reclamado.version
        and trabajo.token_reclamacion = reclamado.token_reclamacion
        and trabajo.reservado_hasta > now()
      returning trabajo.edicion_id as "edicionId"
    `);

    // Si la edición se reencoló mientras este intento usaba el lease, la fila
    // ya representa una versión más nueva. El fallo de la versión antigua no
    // se le aplica, pero sí debe soltar SU propio token para que la nueva quede
    // disponible de inmediato. Un reclamador posterior tendrá otro token y no
    // coincide con esta cerca.
    await tx.execute(sql`
      update trabajo_indexacion_semantica as trabajo
      set reservado_hasta = null,
          token_reclamacion = null,
          proximo_intento = now(),
          actualizado = now()
      from (values ${valores}) as reclamado(edicion_id, version, token_reclamacion)
      where trabajo.edicion_id = reclamado.edicion_id
        and trabajo.version > reclamado.version
        and trabajo.token_reclamacion = reclamado.token_reclamacion
        and trabajo.reservado_hasta > now()
    `);
    return actualizados.length;
  });
}

export async function pendientesIndexacionSemantica(): Promise<number> {
  const [fila] = await db.execute(sql<{ total: number }>`
    select count(*)::int as total
    from trabajo_indexacion_semantica
    where proximo_intento <= now()
      and (reservado_hasta is null or reservado_hasta <= now())
  `);
  return Number(fila?.total ?? 0);
}
