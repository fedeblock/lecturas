import { sql } from 'drizzle-orm';
import { db } from '../db';

/**
 * Las cifras del catálogo, para la línea que va bajo el buscador del inicio.
 *
 * Es la primera respuesta del escritorio: antes de decir qué leer, decir qué
 * hay. Tres `count` sobre índices en una sola consulta.
 */
export type ResumenCatalogo = { obras: number; fisicos: number; ebooks: number };

export async function resumenCatalogo(): Promise<ResumenCatalogo> {
  const filas = await db.execute(sql`
    select
      (select count(*) from obra)                            as obras,
      (select count(*) from ejemplar where tipo = 'fisico')  as fisicos,
      (select count(*) from ejemplar where tipo = 'digital') as ebooks
  `);
  const f = filas[0];
  return {
    obras: Number(f?.obras ?? 0),
    fisicos: Number(f?.fisicos ?? 0),
    ebooks: Number(f?.ebooks ?? 0)
  };
}

/** Una etiqueta con su cifra, para los chips de «Temas». */
export type Tema = { id: number; nombre: string; n: number };

/**
 * Los temas más usados del catálogo.
 *
 * §6 los llama «el activo más desaprovechado» y los pone como respuesta a «no
 * sé qué leer». Van crudos de Calibre, con el ruido que eso trae —
 * «Verificados», «General»—: la curaduría está anotada en el roadmap y no se
 * adelanta acá.
 */
export async function temasFrecuentes(limite = 12): Promise<Tema[]> {
  const filas = await db.execute(sql`
    select t.id as id, t.nombre as nombre, count(*) as n
    from tag t
    join edicion_tag et on et.tag_id = t.id
    group by t.id, t.nombre
    order by count(*) desc, t.nombre asc
    limit ${limite}
  `);
  return filas.map((f) => ({
    id: Number(f.id), nombre: String(f.nombre), n: Number(f.n)
  }));
}

/** Un libro tal como lo dibuja el `Estante`. */
export type LibroEnEstante = {
  id: number;
  obraId: number;
  edicionId: number;
  titulo: string;
  autor: string;
  paginas: number | null;
  tienePortada: boolean;
  estado: 'terminado';
};

/**
 * Lo que esta persona terminó en el año en curso, lo más reciente primero.
 *
 * Se apoya en `lectura.fin`, que `marcarEstado` escribe al cerrar la lectura.
 * Un libro releído y terminado dos veces el mismo año aparecería dos veces en
 * el estante, y está bien: el estante muestra vueltas de lectura, no títulos
 * del catálogo. Es lo contrario que la lista de «Lecturas», y a propósito —
 * ahí se cuentan libros; acá se ve un año de lectura.
 */
export async function terminadosEsteAnio(usuarioId: number, limite = 40): Promise<LibroEnEstante[]> {
  const filas = await db.execute(sql`
    select
      l.id                                        as id,
      e.obra_id                                   as "obraId",
      e.id                                        as "edicionId",
      e.titulo                                    as titulo,
      coalesce(string_agg(distinct a.nombre, ', '), '') as autor,
      e.paginas                                   as paginas,
      (e.portada_ruta is not null or e.portada_externa_ruta is not null) as "tienePortada"
    from lectura l
    join edicion e on e.id = l.edicion_id
    left join obra_autor oa on oa.obra_id = e.obra_id
    left join autor a on a.id = oa.autor_id
    where l.usuario_id = ${usuarioId}
      and l.estado = 'terminado'
      and l.fin >= date_trunc('year', now())
    group by l.id, e.id
    order by l.fin desc
    limit ${limite}
  `);

  return filas.map((f) => ({
    id: Number(f.id),
    obraId: Number(f.obraId),
    edicionId: Number(f.edicionId),
    titulo: String(f.titulo),
    autor: String(f.autor ?? ''),
    paginas: f.paginas === null ? null : Number(f.paginas),
    tienePortada: f.tienePortada === true,
    estado: 'terminado' as const
  }));
}
