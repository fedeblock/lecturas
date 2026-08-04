import { sql } from 'drizzle-orm';
import { db } from '../db';

/**
 * Dónde está una copia. Es UNA de tres cosas, nunca dos.
 *
 * `prestadoA` es tan «dónde está» como un estante: un libro prestado está fuera de
 * casa, con una persona, y esa es la respuesta que busca quien lo tiene en la mano y
 * no lo encuentra en su sitio.
 */
export type CopiaLocalizada = {
  ejemplarId: number;
  tipo: 'fisico' | 'digital';
  /** El estante, o null si es un ebook o si nadie le asignó uno. */
  sitio: string | null;
  /** A quién se lo prestaron, si hay un préstamo abierto. */
  prestadoA: string | null;
  desde: Date | null;
};

export type Paradero = {
  obraId: number;
  edicionId: number;
  titulo: string;
  /** `true` si la ficha sigue siendo mínima: se escaneó y nadie la completó. */
  esFichaMinima: boolean;
  copias: CopiaLocalizada[];
};

/**
 * Qué sabe el catálogo de este ISBN: si ya está, cómo se llama y dónde están sus
 * copias.
 *
 * Existe para avisar ANTES de guardar. Escanear un libro que ya está es lo más
 * normal del mundo —se compró dos veces, o se está recorriendo un estante ya
 * cargado— y hasta ahora la pantalla no decía nada: guardaba una segunda copia en
 * silencio, o mandaba el libro a la cola de revisión sin explicar por qué.
 *
 * El `left join` con `prestamo` va sobre `hasta is null`, que es la condición del
 * índice único parcial `prestamo_abierto_uq`: como máximo un préstamo abierto por
 * ejemplar, así que la consulta no puede duplicar filas. Con `order by desde desc
 * limit 1` habría hecho falta una subconsulta por copia.
 *
 * Devuelve `null` si el ISBN no está en el catálogo, que es el caso normal al
 * escanear una biblioteca nueva.
 */
export async function dondeEstaElIsbn(isbn13: string): Promise<Paradero | null> {
  const filas = await db.execute(sql`
    select
      e.id                        as "edicionId",
      e.obra_id                   as "obraId",
      e.titulo                    as titulo,
      e.fuente_metadatos          as fuente,
      ej.id                       as "ejemplarId",
      ej.tipo                     as tipo,
      s.nombre                    as sitio,
      coalesce(u.nombre, p.a_texto) as "prestadoA",
      p.desde                     as desde
    from edicion e
    -- Las copias dadas de baja no están en ninguna parte, que es justo lo que
    -- esta consulta contesta. Va en el JOIN y no en el WHERE para que siga
    -- siendo un inner join: una edición cuyas copias están todas retiradas se
    -- comporta como una edición sin copias, que ya devolvía null.
    join ejemplar ej on ej.edicion_id = e.id and ej.retirado_en is null
    left join sitio s on s.id = ej.sitio_id
    left join prestamo p on p.ejemplar_id = ej.id and p.hasta is null
    left join usuario u on u.id = p.a_usuario_id
    where e.isbn13 = ${isbn13}
    order by ej.id
  `);

  if (filas.length === 0) return null;

  const primera = filas[0];
  return {
    obraId: Number(primera.obraId),
    edicionId: Number(primera.edicionId),
    titulo: String(primera.titulo),
    esFichaMinima: primera.fuente === 'scan-sin-metadata',
    copias: filas.map((f) => ({
      ejemplarId: Number(f.ejemplarId),
      tipo: f.tipo === 'digital' ? 'digital' : 'fisico',
      sitio: f.sitio === null ? null : String(f.sitio),
      prestadoA: f.prestadoA === null ? null : String(f.prestadoA),
      desde: f.desde === null ? null : new Date(f.desde as string)
    }))
  };
}
