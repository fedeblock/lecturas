import type { Sql } from 'postgres';

/**
 * Fundir lecturas duplicadas de un mismo libro.
 *
 * Vive acá y no dentro del script para poder probarlo: es código destructivo
 * —borra filas de `lectura`, y `nota.lectura_id` es `on delete cascade`— y el
 * orden de sus dos escrituras es exactamente la clase de regla que se rompe en
 * silencio con un descuido. Sin un test que lo fije, es el mismo error que
 * causó el duplicado: una regla que solo existe en la cabeza de quien la
 * escribió.
 *
 * Hay DOS oficios acá, y conviene no confundirlos:
 *
 * - **Fusión completa** (`soloAbiertas: false`): junta todas las filas de un
 *   libro en una. Es la limpieza histórica de lo que dejó el defecto, se mira a
 *   ojo y se corre UNA vez. No puede correr sola en cada despliegue: una
 *   relectura legítima —dos filas, una cerrada y una abierta— es indistinguible
 *   de un duplicado accidental si solo se cuenta cuántas filas hay, y fundirla
 *   borraría la vuelta anterior que «Releer» promete guardar.
 *
 * - **Solo abiertas** (`soloAbiertas: true`): junta únicamente las lecturas
 *   ABIERTAS de un libro, y deja las cerradas donde están. Es lo único que hace
 *   falta para que `lectura_abierta_uq` pueda crearse, porque es la única
 *   colisión que ese índice no tolera. Es inocuo con las relecturas y por eso sí
 *   puede ir en el despliegue.
 */

/**
 * `inicio` y `fin` se tipan como `Date | string` a propósito, y no por
 * pereza: postgres.js devuelve `Date` cuando el script corre bajo node a secas
 * —que es como corre en producción— y cadenas cuando el mismo código corre
 * dentro de vitest. Comparar cadenas con `+fecha` da `NaN`, `sort` no reordena
 * nada y la fusión se queda con la primera fila en vez de con la más nueva: el
 * fin de la vuelta fundida salía mal. Lo atrapó el test, que es justo lo que un
 * test de esto tenía que atrapar.
 */
export type FilaLectura = {
  id: number;
  usuario_id: number;
  edicion_id: number;
  estado: 'pendiente' | 'leyendo' | 'terminado' | 'abandonado';
  inicio: Date | string | null;
  fin: Date | string | null;
  progreso_pct: number;
  valoracion: number | null;
  notas: number;
};

export type Fusion = {
  viva: FilaLectura;
  perdedoras: FilaLectura[];
  inicio: Date | null;
  fin: Date | null;
  valoracion: number | null;
  progreso: number;
  notas: number;
};

const CERRADOS = ['terminado', 'abandonado'];

/** Las que existen, ya normalizadas a `Date` y ordenadas de vieja a nueva. */
const ordenadas = (ds: (Date | string | null)[]): Date[] =>
  ds.filter((d) => d !== null).map((d) => new Date(d)).sort((a, b) => +a - +b);

/** La más vieja de las fechas que existen; `null` si no hay ninguna. */
const menor = (ds: (Date | string | null)[]) => ordenadas(ds)[0] ?? null;
/** La más nueva de las fechas que existen; `null` si no hay ninguna. */
const mayor = (ds: (Date | string | null)[]) => ordenadas(ds).at(-1) ?? null;

/**
 * Los grupos a fundir, cada uno ordenado por id.
 *
 * Con `soloAbiertas`, el grupo trae SOLO las filas abiertas: las cerradas del
 * mismo libro ni se seleccionan, así que no hay forma de que la fusión las
 * toque. Es la diferencia entre los dos oficios, y está en el SELECT a
 * propósito — más abajo ya no se puede distinguir.
 */
export async function gruposDuplicados(
  sql: Sql, soloAbiertas: boolean
): Promise<FilaLectura[][]> {
  const filas = soloAbiertas
    ? await sql<FilaLectura[]>`
        select
          l.id, l.usuario_id, l.edicion_id, l.estado, l.inicio, l.fin,
          l.progreso_pct, l.valoracion,
          (select count(*)::int from nota n where n.lectura_id = l.id) as notas
        from lectura l
        where l.fin is null and (l.usuario_id, l.edicion_id) in (
          select usuario_id, edicion_id from lectura
          where fin is null group by 1, 2 having count(*) > 1
        )
        order by l.usuario_id, l.edicion_id, l.id
      `
    : await sql<FilaLectura[]>`
        select
          l.id, l.usuario_id, l.edicion_id, l.estado, l.inicio, l.fin,
          l.progreso_pct, l.valoracion,
          (select count(*)::int from nota n where n.lectura_id = l.id) as notas
        from lectura l
        where (l.usuario_id, l.edicion_id) in (
          select usuario_id, edicion_id from lectura group by 1, 2 having count(*) > 1
        )
        order by l.usuario_id, l.edicion_id, l.id
      `;

  const grupos = new Map<string, FilaLectura[]>();
  for (const f of filas) {
    const clave = `${f.usuario_id}:${f.edicion_id}`;
    grupos.set(clave, [...(grupos.get(clave) ?? []), f]);
  }
  return [...grupos.values()];
}

/**
 * Qué queda de un grupo. Puro: decide, no escribe.
 *
 * La superviviente es la ÚLTIMA. Es la que la aplicación viene mostrando
 * —`ultimaLectura` y el `distinct on` se quedan con la de mayor id—, así que
 * conservar su estado es no cambiarle a nadie lo que ya veía en pantalla.
 */
export function planFusion(grupo: FilaLectura[]): Fusion {
  const viva = grupo[grupo.length - 1];
  const perdedoras = grupo.slice(0, -1);
  const cierra = CERRADOS.includes(viva.estado);

  // El inicio más viejo y el fin más nuevo: la vuelta fundida abarca todo lo que
  // abarcaban las filas sueltas. Una lectura abierta no puede tener fin.
  const inicio = viva.estado === 'pendiente' ? null : menor(grupo.map((f) => f.inicio));
  const fin = cierra ? mayor(grupo.map((f) => f.fin)) : null;
  // La valoración no se pierde por estar en la fila equivocada: se fue a una de
  // ellas y cuál fue depende del orden en que se apretaron los botones.
  const valoracion =
    viva.valoracion ?? [...grupo].reverse().find((f) => f.valoracion !== null)?.valoracion ?? null;

  return {
    viva, perdedoras, inicio, fin, valoracion,
    progreso: progresoFundido(viva),
    notas: grupo.reduce((n, f) => n + f.notas, 0)
  };
}

/**
 * El progreso de la fila fundida, con el mismo criterio que `progresoAlCorregir`
 * usa en la aplicación: un libro terminado va al 100 y uno sin empezar a 0, y un
 * 100 en cualquier otro estado es un resto que escribió la máquina al cerrar
 * —«abandonado al 100 %» es una contradicción: quien llegó al final lo terminó—.
 */
function progresoFundido(viva: FilaLectura): number {
  if (viva.estado === 'terminado') return 100;
  if (viva.estado === 'pendiente') return 0;
  return viva.progreso_pct === 100 ? 0 : viva.progreso_pct;
}

/**
 * Aplica una fusión y devuelve cuántas notas se repuntaron.
 *
 * **El orden de las tres escrituras no es negociable.** `nota.lectura_id` es
 * `on delete cascade`: borrar las perdedoras antes de mover sus notas se las
 * lleva en silencio, y una nota es trabajo humano. Va todo en una transacción
 * para que no exista un instante en que las notas apunten a una fila que ya no
 * está.
 */
export async function aplicarFusion(sql: Sql, f: Fusion): Promise<number> {
  if (f.perdedoras.length === 0) return 0;
  const ids = f.perdedoras.map((p) => p.id);

  return await sql.begin(async (tx) => {
    const movidas = await tx`
      update nota set lectura_id = ${f.viva.id} where lectura_id in ${tx(ids)} returning id
    `;
    await tx`delete from lectura where id in ${tx(ids)}`;
    // Las fechas se mandan en ISO y no como `Date`: bajo vitest este mismo
    // cliente no serializa objetos `Date` («must be of type string or Buffer»).
    // Postgres castea la cadena a `timestamptz` en los dos entornos, así que el
    // texto es lo que funciona en ambos.
    await tx`
      update lectura
      set inicio = ${f.inicio?.toISOString() ?? null}, fin = ${f.fin?.toISOString() ?? null},
          progreso_pct = ${f.progreso}, valoracion = ${f.valoracion}
      where id = ${f.viva.id}
    `;
    return movidas.length;
  }) as unknown as number;
}
