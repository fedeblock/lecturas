import { sql } from 'drizzle-orm';
import { db } from '../db';

export type ResultadoBusqueda = {
  edicionId: number;
  obraId: number;
  titulo: string;
  idioma: string;
  autores: string;
  anio: number | null;
  puntuacion: number;
  tieneFisico: boolean;
  tieneDigital: boolean;
  /**
   * Si hay portada. Va acá para que la grilla no emita `<img>` hacia
   * ediciones sin imagen: serían 404 y un icono roto por cada una.
   */
  tienePortada: boolean;
};

/**
 * Búsqueda por texto sobre el índice en español de Postgres.
 *
 * Se usa plainto_tsquery y no to_tsquery: la consulta viene de un campo de
 * texto libre, y plainto_tsquery trata los operadores (&, |, !, :*) como
 * texto normal en vez de fallar con un error de sintaxis.
 *
 * En la fase 2 esta función se fusiona con la búsqueda vectorial mediante
 * Reciprocal Rank Fusion; por eso ya devuelve una puntuación.
 */
export async function buscarTexto(
  consulta: string,
  opciones: { limite?: number; desplazamiento?: number } = {}
): Promise<ResultadoBusqueda[]> {
  const texto = consulta.trim();
  if (!texto) return [];

  // limite y desplazamiento suelen llegar desde un query string (Task 15),
  // así que se acotan a valores razonables en vez de confiar en el caller:
  // un número negativo o no finito rompería LIMIT/OFFSET en Postgres con un
  // 500, y lo correcto para un catálogo familiar es devolver la primera
  // página en vez de fallar.
  const limite = Number.isFinite(opciones.limite)
    ? Math.min(Math.max(Math.trunc(opciones.limite as number), 1), 200)
    : 50;
  const desplazamiento = Number.isFinite(opciones.desplazamiento)
    ? Math.max(Math.trunc(opciones.desplazamiento as number), 0)
    : 0;

  const filas = await db.execute(sql`
    with consulta as (select plainto_tsquery('espanol_sin_acentos', unaccent(${texto})) as q)
    select
      e.id                                        as "edicionId",
      e.obra_id                                   as "obraId",
      e.titulo                                    as titulo,
      e.idioma                                    as idioma,
      e.anio                                      as anio,
      coalesce(string_agg(distinct a.nombre, ', '), '') as autores,
      ts_rank(e.busqueda, consulta.q)             as puntuacion,
      bool_or(ej.tipo = 'fisico')                 as "tieneFisico",
      bool_or(ej.tipo = 'digital')                as "tieneDigital",
      (e.portada_ruta is not null)                as "tienePortada"
    from edicion e
    cross join consulta
    left join obra_autor oa on oa.obra_id = e.obra_id
    left join autor a on a.id = oa.autor_id
    left join ejemplar ej on ej.edicion_id = e.id
    where e.busqueda @@ consulta.q
    group by e.id, consulta.q
    order by puntuacion desc, e.titulo asc, e.id asc
    limit ${limite} offset ${desplazamiento}
  `);

  return filas.map((f) => ({
    edicionId: Number(f.edicionId),
    obraId: Number(f.obraId),
    titulo: String(f.titulo),
    idioma: String(f.idioma),
    autores: String(f.autores ?? ''),
    anio: f.anio === null ? null : Number(f.anio),
    puntuacion: Number(f.puntuacion),
    tieneFisico: f.tieneFisico === true,
    tieneDigital: f.tieneDigital === true,
    tienePortada: f.tienePortada === true
  }));
}
