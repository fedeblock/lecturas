import { sql, type SQL } from 'drizzle-orm';
import { db } from '../db';
import type { ResultadoBusqueda } from '../busqueda/texto';

/**
 * Una entrada de un índice: el valor que va en la URL, cómo se lee, y cuántos
 * libros hay. `decada` la llena solo la faceta de año, que es la única que
 * agrupa sus entradas bajo un encabezado.
 */
export type EntradaIndice = {
  valor: string;
  etiqueta: string;
  conteo: number;
  decada?: string;
};

export type Pagina = { limite?: number; desplazamiento?: number };

export type CampoFiltro = 'inicialTitulo' | 'autor' | 'etiqueta' | 'editorial' | 'anio' | 'idioma';

/**
 * Acota límite y desplazamiento. Los dos suelen llegar de un query string, así
 * que un negativo o un no-finito se corrigen en vez de convertirse en un
 * LIMIT/OFFSET inválido que Postgres rechazaría con un 500. Es la misma
 * política que `buscarTexto`.
 */
export function acotar(p: Pagina = {}): { limite: number; desplazamiento: number } {
  const limite = Number.isFinite(p.limite)
    ? Math.min(Math.max(Math.trunc(p.limite as number), 1), 200)
    : 100;
  const desplazamiento = Number.isFinite(p.desplazamiento)
    ? Math.max(Math.trunc(p.desplazamiento as number), 0)
    : 0;
  return { limite, desplazamiento };
}

/**
 * La inicial de una cadena ya normalizada, para agrupar.
 *
 * `titulo_norm` y `nombre_norm` vienen en minúsculas y SIN acentos —«Últimos
 * testigos» se guarda como `ultimos testigos`—, así que la Ú cae en la U y no
 * en un cajón propio. Todo lo que no sea una letra a-z (cifras, comillas,
 * paréntesis) va al cajón '#': son 14 ediciones del catálogo real.
 */
const INICIAL = (columna: SQL) => sql`
  case when left(${columna}, 1) between 'a' and 'z' then left(${columna}, 1) else '#' end
`;

/**
 * El orden de la fila de letras: A-Z y el cajón '#' al final.
 *
 * Sin esto, `order by 1` pone '#' primero —vale menos que 'a' en ASCII— y el
 * índice de autores abría en un cajón con un solo nombre japonés en vez de en
 * la A. Es además la convención de cualquier índice de biblioteca.
 *
 * Repite la expresión en vez de citar el alias `valor`: Postgres admite un
 * alias de salida en ORDER BY solo como referencia suelta, nunca dentro de una
 * expresión. El `1` final sí es la posición de la columna, que es legal.
 */
const ORDEN_INICIAL = (columna: SQL) =>
  sql`case when ${INICIAL(columna)} = '#' then 1 else 0 end, 1`;

export async function inicialesDeTitulo(): Promise<EntradaIndice[]> {
  const filas = await db.execute(sql`
    select ${INICIAL(sql`e.titulo_norm`)} as valor, count(*) as conteo
    from edicion e
    group by 1 order by ${ORDEN_INICIAL(sql`e.titulo_norm`)}
  `);
  return filas.map((f) => ({
    valor: String(f.valor), etiqueta: String(f.valor).toUpperCase(), conteo: Number(f.conteo)
  }));
}

export async function inicialesDeAutor(): Promise<EntradaIndice[]> {
  const filas = await db.execute(sql`
    select ${INICIAL(sql`a.nombre_norm`)} as valor, count(distinct a.id) as conteo
    from autor a
    join obra_autor oa on oa.autor_id = a.id
    group by 1 order by ${ORDEN_INICIAL(sql`a.nombre_norm`)}
  `);
  return filas.map((f) => ({
    valor: String(f.valor), etiqueta: String(f.valor).toUpperCase(), conteo: Number(f.conteo)
  }));
}

export async function inicialesDeEditorial(): Promise<EntradaIndice[]> {
  const filas = await db.execute(sql`
    select ${INICIAL(sql`lower(unaccent(e.editorial))`)} as valor,
           count(distinct e.editorial) as conteo
    from edicion e
    where e.editorial is not null and e.editorial <> ''
    group by 1 order by ${ORDEN_INICIAL(sql`lower(unaccent(e.editorial))`)}
  `);
  return filas.map((f) => ({
    valor: String(f.valor), etiqueta: String(f.valor).toUpperCase(), conteo: Number(f.conteo)
  }));
}

export async function autoresPorInicial(inicial: string, p: Pagina = {}): Promise<EntradaIndice[]> {
  const { limite, desplazamiento } = acotar(p);
  const filas = await db.execute(sql`
    select a.id as valor, a.nombre as etiqueta, count(distinct e.id) as conteo
    from autor a
    join obra_autor oa on oa.autor_id = a.id
    join edicion e on e.obra_id = oa.obra_id
    where ${INICIAL(sql`a.nombre_norm`)} = ${inicial}
    group by a.id, a.nombre
    order by a.nombre_norm asc
    limit ${limite} offset ${desplazamiento}
  `);
  return filas.map((f) => ({
    valor: String(f.valor), etiqueta: String(f.etiqueta), conteo: Number(f.conteo)
  }));
}

export async function editorialesPorInicial(inicial: string, p: Pagina = {}): Promise<EntradaIndice[]> {
  const { limite, desplazamiento } = acotar(p);
  const filas = await db.execute(sql`
    select e.editorial as valor, e.editorial as etiqueta, count(*) as conteo
    from edicion e
    where e.editorial is not null and e.editorial <> ''
      and ${INICIAL(sql`lower(unaccent(e.editorial))`)} = ${inicial}
    group by e.editorial
    order by lower(unaccent(e.editorial)) asc
    limit ${limite} offset ${desplazamiento}
  `);
  return filas.map((f) => ({
    valor: String(f.valor), etiqueta: String(f.etiqueta), conteo: Number(f.conteo)
  }));
}

/**
 * Las etiquetas van por cantidad y no alfabéticamente: con 1233 etiquetas sin
 * curar, lo útil es ver primero la que tiene 348 libros, no la que tiene uno.
 */
export async function etiquetasPorFrecuencia(p: Pagina = {}): Promise<EntradaIndice[]> {
  const { limite, desplazamiento } = acotar(p);
  const filas = await db.execute(sql`
    select t.id as valor, t.nombre as etiqueta, count(*) as conteo
    from tag t
    join edicion_tag et on et.tag_id = t.id
    group by t.id, t.nombre
    order by count(*) desc, t.nombre asc
    limit ${limite} offset ${desplazamiento}
  `);
  return filas.map((f) => ({
    valor: String(f.valor), etiqueta: String(f.etiqueta), conteo: Number(f.conteo)
  }));
}

/**
 * Un año por entrada, con la década a la que pertenece.
 *
 * La década NO es el valor: `/explorar/anio/1967` filtra por año exacto, así
 * que la década es solo el encabezado con el que la plantilla agrupa la lista.
 * Devolverla calculada acá evita repetir el cálculo en el template.
 *
 * Las ediciones sin año simplemente no aparecen: son un dato que falta, no una
 * década más.
 */
export async function aniosPorDecada(): Promise<EntradaIndice[]> {
  const filas = await db.execute(sql`
    select e.anio as anio, (e.anio / 10) * 10 as decada, count(*) as conteo
    from edicion e
    where e.anio is not null
    group by 1, 2
    order by 1 desc
  `);
  return filas.map((f) => ({
    valor: String(f.anio),
    etiqueta: String(f.anio),
    decada: String(f.decada),
    conteo: Number(f.conteo)
  }));
}

export async function idiomasPorFrecuencia(): Promise<EntradaIndice[]> {
  const filas = await db.execute(sql`
    select e.idioma as valor, count(*) as conteo
    from edicion e
    group by 1 order by count(*) desc, 1 asc
  `);
  return filas.map((f) => ({
    valor: String(f.valor), etiqueta: String(f.valor), conteo: Number(f.conteo)
  }));
}

/**
 * La condición WHERE de cada faceta.
 *
 * El valor SIEMPRE entra como parámetro (`${valor}`), nunca interpolado: llega
 * de la URL. Para año se convierte a número primero, porque comparar un
 * integer contra texto arbitrario aborta la consulta con un error de Postgres
 * en vez de devolver cero filas — y un año ilegible en la URL tiene que dar
 * una lista vacía, no un 500.
 */
function condicion(campo: CampoFiltro, valor: string): SQL | null {
  switch (campo) {
    case 'inicialTitulo':
      return sql`${INICIAL(sql`e.titulo_norm`)} = ${valor}`;
    case 'autor': {
      const id = Number(valor);
      if (!Number.isInteger(id) || id <= 0) return null;
      return sql`exists (select 1 from obra_autor oa2 where oa2.obra_id = e.obra_id and oa2.autor_id = ${id})`;
    }
    case 'etiqueta': {
      const id = Number(valor);
      if (!Number.isInteger(id) || id <= 0) return null;
      return sql`exists (select 1 from edicion_tag et2 where et2.edicion_id = e.id and et2.tag_id = ${id})`;
    }
    case 'editorial':
      return sql`e.editorial = ${valor}`;
    case 'anio': {
      const anio = Number(valor);
      if (!Number.isInteger(anio)) return null;
      return sql`e.anio = ${anio}`;
    }
    case 'idioma':
      return sql`e.idioma = ${valor}`;
  }
}

/**
 * Las ediciones de una faceta, con la MISMA forma que devuelve `buscarTexto`,
 * para que la tarjeta de resultado sea una sola en toda la aplicación.
 *
 * No reutiliza `buscarTexto`: esa función está construida sobre
 * `plainto_tsquery` y devuelve [] con texto vacío, que es lo contrario de lo
 * que hace falta acá. `puntuacion` va en 0 porque hojear no ordena por
 * relevancia; el orden es alfabético.
 */
export async function edicionesPor(
  campo: CampoFiltro, valor: string, p: Pagina = {}
): Promise<ResultadoBusqueda[]> {
  const donde = condicion(campo, valor);
  if (!donde) return [];
  const { limite, desplazamiento } = acotar(p);

  const filas = await db.execute(sql`
    select
      e.id                                        as "edicionId",
      e.obra_id                                   as "obraId",
      e.titulo                                    as titulo,
      e.idioma                                    as idioma,
      e.anio                                      as anio,
      coalesce(string_agg(distinct a.nombre, ', '), '') as autores,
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
    puntuacion: 0,
    tieneFisico: f.tieneFisico === true,
    tieneDigital: f.tieneDigital === true,
    tienePortada: f.tienePortada === true
  }));
}

export async function contarEdicionesPor(campo: CampoFiltro, valor: string): Promise<number> {
  const donde = condicion(campo, valor);
  if (!donde) return 0;
  const filas = await db.execute(sql`select count(*) as n from edicion e where ${donde}`);
  return Number(filas[0]?.n ?? 0);
}
