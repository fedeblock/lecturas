import { sql, type SQL } from 'drizzle-orm';
import { db } from '../db';
import { TIPOS_EBOOK } from '../calibre/tipos';
import type { ConsultaLectores, PublicacionLectores } from './tipos';

const FORMATOS = sql.join(Object.keys(TIPOS_EBOOK).map(f => sql`${f}`), sql`, `);
const ELEGIBLE = sql`exists (
  select 1 from ejemplar ej cross join lateral jsonb_array_elements(coalesce(ej.formatos, '[]'::jsonb)) f
  where ej.edicion_id = e.id and ej.tipo = 'digital' and ej.retirado_en is null
    and upper(f->>'formato') in (${FORMATOS})
)`;
const EPOCA = new Date('1970-01-01T00:00:00Z');
function condicion(c: Partial<ConsultaLectores> & { edicionId?: number } = {}): SQL {
  const partes = [ELEGIBLE];
  if (c.edicionId !== undefined) partes.push(sql`e.id = ${c.edicionId}`);
  if (c.autorId !== undefined) partes.push(sql`exists (select 1 from obra_autor oa where oa.obra_id = e.obra_id and oa.autor_id = ${c.autorId})`);
  if (c.etiquetaId !== undefined) partes.push(sql`exists (select 1 from edicion_tag et where et.edicion_id = e.id and et.tag_id = ${c.etiquetaId})`);
  if (c.q !== undefined) {
    const q = c.q.trim();
    partes.push(q ? sql`e.busqueda @@ plainto_tsquery('espanol_sin_acentos', unaccent(${q}))` : sql`false`);
  }
  return sql.join(partes, sql` and `);
}
function paginaValida(pagina: number) {
  if (!Number.isSafeInteger(pagina) || pagina < 1) throw new Error('Invalid catalog page');
}
async function resumen(donde: SQL) {
  const [r] = await db.execute(sql`select count(*)::int as total, max(e.actualizado) as fecha from edicion e where ${donde}`);
  return { total: Number(r.total), actualizado: r.fecha ? new Date(r.fecha as string) : EPOCA };
}
export const resumenCatalogo = () => resumen(ELEGIBLE);

async function publicaciones(donde: SQL, limite: number, offset: number, orden: 'titulo' | 'recientes'): Promise<PublicacionLectores[]> {
  const ordenSql = orden === 'recientes'
    ? sql`(select min(ej.creado) from ejemplar ej where ej.edicion_id = e.id and ej.tipo = 'digital' and ej.retirado_en is null) desc, e.id desc`
    : sql`e.titulo_norm asc, e.id asc`;
  const filas = await db.execute(sql`select e.id, e.obra_id, e.titulo, e.idioma, e.editorial, e.anio,
    coalesce(e.isbn13, e.isbn10) as isbn, e.sinopsis, e.actualizado,
    (e.portada_ruta is not null or e.portada_externa_ruta is not null) as portada
    from edicion e where ${donde} order by ${ordenSql} limit ${limite} offset ${offset}`);
  if (!filas.length) return [];
  const ids = sql.join(filas.map(f => sql`${Number(f.id)}`), sql`, `);
  // Tres consultas por lote, nunca una ficha ni una lectura SQLite por entrada.
  const [autores, etiquetas, adquisiciones] = await Promise.all([
    db.execute(sql`select e.id as edicion_id, a.id, a.nombre from edicion e join obra_autor oa on oa.obra_id = e.obra_id
      join autor a on a.id = oa.autor_id where e.id in (${ids}) order by oa.orden, a.id`),
    db.execute(sql`select et.edicion_id, t.id, t.nombre from edicion_tag et join tag t on t.id = et.tag_id
      where et.edicion_id in (${ids}) order by t.nombre, t.id`),
    db.execute(sql`select distinct on (ej.edicion_id, upper(f->>'formato')) ej.edicion_id, ej.id as ejemplar_id,
      upper(f->>'formato') as formato, f->>'bytes' as bytes
      from ejemplar ej cross join lateral jsonb_array_elements(coalesce(ej.formatos, '[]'::jsonb)) f
      where ej.edicion_id in (${ids}) and ej.tipo = 'digital' and ej.retirado_en is null
        and upper(f->>'formato') in (${FORMATOS})
      order by ej.edicion_id, upper(f->>'formato'), ej.id`)
  ]);
  return filas.map(f => ({
    edicionId: Number(f.id), obraId: Number(f.obra_id), titulo: String(f.titulo), idioma: String(f.idioma),
    editorial: f.editorial === null ? null : String(f.editorial), anio: f.anio === null ? null : Number(f.anio),
    isbn: f.isbn === null ? null : String(f.isbn), sinopsis: f.sinopsis === null ? null : String(f.sinopsis),
    actualizado: new Date(f.actualizado as string), tienePortada: f.portada === true,
    autores: autores.filter(a => Number(a.edicion_id) === Number(f.id)).map(a => ({ id: Number(a.id), nombre: String(a.nombre) })),
    etiquetas: etiquetas.filter(t => Number(t.edicion_id) === Number(f.id)).map(t => ({ id: Number(t.id), nombre: String(t.nombre) })),
    adquisiciones: adquisiciones.filter(a => Number(a.edicion_id) === Number(f.id)).map(a => {
      const bytes = a.bytes === null ? null : Number(a.bytes);
      return { ejemplarId: Number(a.ejemplar_id), formato: String(a.formato), tipo: TIPOS_EBOOK[String(a.formato)],
        bytes: bytes !== null && Number.isSafeInteger(bytes) && bytes >= 0 ? bytes : null };
    })
  }));
}
export async function listarPublicaciones(c: ConsultaLectores) {
  paginaValida(c.pagina);
  if (![20, 50].includes(c.porPagina) || !['titulo', 'recientes'].includes(c.orden) || (c.q?.length ?? 0) > 200) throw new Error('Invalid catalog query');
  const donde = condicion(c), r = await resumen(donde);
  if (c.pagina > Math.ceil(r.total / c.porPagina)) return { ...r, publicaciones: [] as PublicacionLectores[] };
  return { ...r, publicaciones: await publicaciones(donde, c.porPagina, (c.pagina - 1) * c.porPagina, c.orden) };
}
export async function obtenerPublicacion(edicionId: number) {
  return (await publicaciones(condicion({ edicionId }), 1, 0, 'titulo'))[0] ?? null;
}
async function indice(tipo: 'autor' | 'etiqueta', pagina: number) {
  paginaValida(pagina);
  const origen = tipo === 'autor'
    ? sql`autor a join obra_autor oa on oa.autor_id = a.id join edicion e on e.obra_id = oa.obra_id`
    : sql`tag a join edicion_tag et on et.tag_id = a.id join edicion e on e.id = et.edicion_id`;
  const cte = sql`with indice as (select a.id, a.nombre, count(distinct e.id)::int as cantidad,
    max(e.actualizado) as fecha from ${origen} where ${ELEGIBLE} group by a.id, a.nombre)`;
  const [r] = await db.execute(sql`${cte} select count(*)::int as total, (select max(e.actualizado) from edicion e where ${ELEGIBLE}) as fecha from indice`);
  const total = Number(r.total), actualizado = r.fecha ? new Date(r.fecha as string) : EPOCA;
  const filas = pagina > Math.ceil(total / 50) ? [] : await db.execute(sql`${cte}
    select id, nombre, cantidad from indice order by lower(unaccent(nombre)), id limit 50 offset ${(pagina - 1) * 50}`);
  return { total, actualizado, entradas: filas.map(f => ({ id: Number(f.id), nombre: String(f.nombre), cantidad: Number(f.cantidad) })) };
}
export const listarAutores = (pagina: number) => indice('autor', pagina);
export const listarEtiquetas = (pagina: number) => indice('etiqueta', pagina);
