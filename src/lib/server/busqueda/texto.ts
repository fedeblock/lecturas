import { sql, type SQL } from 'drizzle-orm';
import { db } from '../db';
import type { Filtros } from './consulta';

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
/**
 * Las condiciones que aportan los prefijos y el formulario avanzado.
 *
 * Todas se aplican con AND sobre el resultado del índice de texto: acotar es
 * restar, no sumar. Cada valor entra como parámetro, nunca interpolado — la
 * consulta viene de un campo de texto libre.
 */
function condicionesDe(f: Filtros): SQL[] {
  const cs: SQL[] = [];

  // `unaccent` en los dos lados: buscar «garcia marquez» tiene que encontrar
  // a «García Márquez», igual que hace el índice de texto completo.
  if (f.autor) {
    cs.push(sql`exists (
      select 1 from obra_autor oa2 join autor a2 on a2.id = oa2.autor_id
      where oa2.obra_id = e.obra_id
        and lower(unaccent(a2.nombre)) like '%' || lower(unaccent(${f.autor})) || '%'
    )`);
  }
  if (f.titulo) {
    cs.push(sql`lower(unaccent(e.titulo)) like '%' || lower(unaccent(${f.titulo})) || '%'`);
  }
  if (f.editorial) {
    cs.push(sql`lower(unaccent(coalesce(e.editorial, ''))) like '%' || lower(unaccent(${f.editorial})) || '%'`);
  }
  if (f.etiqueta) {
    cs.push(sql`exists (
      select 1 from edicion_tag et2 join tag t2 on t2.id = et2.tag_id
      where et2.edicion_id = e.id
        and lower(unaccent(t2.nombre)) like '%' || lower(unaccent(${f.etiqueta})) || '%'
    )`);
  }
  if (f.idioma) cs.push(sql`e.idioma = ${f.idioma}`);
  if (f.anio !== undefined) cs.push(sql`e.anio = ${f.anio}`);
  if (f.anioDesde !== undefined) cs.push(sql`e.anio >= ${f.anioDesde}`);
  if (f.anioHasta !== undefined) cs.push(sql`e.anio <= ${f.anioHasta}`);

  // El formato es una propiedad de los EJEMPLARES, no de la edición: filtrar
  // por «físico» es preguntar si existe alguno, no mirar una columna.
  if (f.formato) {
    cs.push(sql`exists (
      select 1 from ejemplar ej2 where ej2.edicion_id = e.id and ej2.tipo = ${f.formato}
    )`);
  }

  /*
    Y dónde está, que es lo mismo un escalón más abajo: del ejemplar al sitio.

    **No hace falta excluir los retirados a mano.** `ejemplar_retirado_ck` ya
    exige que un ejemplar dado de baja tenga `sitio_id` nulo —su comentario dice
    justamente «no dejar un ejemplar retirado ocupando sitio en Living, estante
    3»—, así que colgarse del sitio los deja fuera solo. Un `retirado_en is
    null` acá sería una segunda copia de esa regla, que es la manera de que las
    dos se separen algún día.

    Un ejemplar PRESTADO sí entra: el estante al que va a volver sigue siendo el
    suyo, y la ficha ya lo cuenta así.

    Sin `sitio_id` no cae en ninguna localización, ni siquiera en la de su
    dueño. Es el caso que la columna admite y que hoy no existe en producción,
    donde los 7 físicos tienen sitio.

    Los digitales no pueden entrar nunca: `ejemplar_digital_ck` les prohíbe
    tener sitio.
  */
  if (f.sitioId !== undefined) {
    cs.push(sql`exists (
      select 1 from ejemplar ej3
      where ej3.edicion_id = e.id and ej3.sitio_id = ${f.sitioId}
    )`);
  } else if (f.localizacionId !== undefined) {
    cs.push(sql`exists (
      select 1 from ejemplar ej3 join sitio s3 on s3.id = ej3.sitio_id
      where ej3.edicion_id = e.id and s3.localizacion_id = ${f.localizacionId}
    )`);
  }

  return cs;
}
export async function buscarTexto(
  consulta: string,
  opciones: { limite?: number; desplazamiento?: number; filtros?: Filtros } = {}
): Promise<ResultadoBusqueda[]> {
  const texto = consulta.trim();
  const filtros = opciones.filtros ?? { texto };
  const condiciones = condicionesDe(filtros);

  // Sin texto NI filtros no hay búsqueda que hacer. Con filtros y sin texto sí
  // la hay: `autor:borges` a secas es una consulta perfectamente legítima, y
  // antes devolvía vacío porque el índice de texto no tenía nada que buscar.
  if (!texto && condiciones.length === 0) return [];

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

  // Con texto, el índice manda y el orden es por relevancia. Sin texto, lo que
  // queda es un filtro puro y el orden tiene que ser alfabético: `ts_rank`
  // contra una consulta vacía da 0 para todas las filas y el resultado saldría
  // en el orden físico de la tabla, que no es ninguno.
  const porTexto = texto.length > 0;
  const condicionTexto = porTexto ? [sql`e.busqueda @@ consulta.q`] : [];
  const donde = sql.join([...condicionTexto, ...condiciones], sql` and `);

  // No se construye siquiera un tsquery cuando sólo hay filtros. Además de
  // ser trabajo inútil, Postgres evalúa plainto_tsquery('') durante el GROUP
  // BY y emite un NOTICE por las filas consideradas. Las dos ramas mantienen
  // exactamente la misma forma de resultado para que el mapeo siga compartido.
  const filas = porTexto
    ? await db.execute(sql`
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
        (e.portada_ruta is not null or e.portada_externa_ruta is not null) as "tienePortada"
      from edicion e
      cross join consulta
      left join obra_autor oa on oa.obra_id = e.obra_id
      left join autor a on a.id = oa.autor_id
      left join ejemplar ej on ej.edicion_id = e.id
      where ${donde}
      group by e.id, consulta.q
      order by puntuacion desc, e.titulo asc, e.id asc
      limit ${limite} offset ${desplazamiento}
    `)
    : await db.execute(sql`
      select
        e.id                                        as "edicionId",
        e.obra_id                                   as "obraId",
        e.titulo                                    as titulo,
        e.idioma                                    as idioma,
        e.anio                                      as anio,
        coalesce(string_agg(distinct a.nombre, ', '), '') as autores,
        0::real                                     as puntuacion,
        bool_or(ej.tipo = 'fisico')                 as "tieneFisico",
        bool_or(ej.tipo = 'digital')                as "tieneDigital",
        (e.portada_ruta is not null or e.portada_externa_ruta is not null) as "tienePortada"
      from edicion e
      left join obra_autor oa on oa.obra_id = e.obra_id
      left join autor a on a.id = oa.autor_id
      left join ejemplar ej on ej.edicion_id = e.id
      where ${donde}
      group by e.id
      order by e.titulo_norm asc, e.id asc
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

/** Recupera tarjetas para un ranking externo sin saltarse los filtros vigentes. */
export async function buscarPorEdicionIds(ids: number[], filtros: Filtros): Promise<ResultadoBusqueda[]> {
  const seguros = [...new Set(ids.filter((id) => Number.isInteger(id) && id > 0))];
  if (seguros.length === 0) return [];
  const condiciones = condicionesDe(filtros);
  const donde = sql.join([sql`e.id in (${sql.join(seguros.map((id) => sql`${id}`), sql`, `)})`, ...condiciones], sql` and `);
  const filas = await db.execute(sql`
    select e.id as "edicionId", e.obra_id as "obraId", e.titulo, e.idioma, e.anio,
      coalesce(string_agg(distinct a.nombre, ', '), '') as autores,
      0::real as puntuacion, bool_or(ej.tipo = 'fisico') as "tieneFisico",
      bool_or(ej.tipo = 'digital') as "tieneDigital",
      (e.portada_ruta is not null or e.portada_externa_ruta is not null) as "tienePortada"
    from edicion e
    left join obra_autor oa on oa.obra_id = e.obra_id
    left join autor a on a.id = oa.autor_id
    left join ejemplar ej on ej.edicion_id = e.id
    where ${donde} group by e.id order by e.id
  `);
  return filas.map((f) => ({
    edicionId: Number(f.edicionId), obraId: Number(f.obraId), titulo: String(f.titulo), idioma: String(f.idioma),
    autores: String(f.autores ?? ''), anio: f.anio === null ? null : Number(f.anio), puntuacion: Number(f.puntuacion),
    tieneFisico: f.tieneFisico === true, tieneDigital: f.tieneDigital === true, tienePortada: f.tienePortada === true
  }));
}
