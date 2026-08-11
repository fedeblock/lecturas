import { and, eq, or, asc, sql } from 'drizzle-orm';
import { m } from '$lib/paraglide/messages.js';
import { db } from '../db';
import {
  lista, listaItem, obra, usuario, etiquetaLista, listaEtiqueta,
  type Lista, type Visibilidad, type EtiquetaLista
} from '../db/schema';
import type { Usuario } from '../auth/session';

export async function crearLista(
  usuarioId: number,
  nombre: string,
  opciones: { descripcion?: string; visibilidad?: Visibilidad; colaborativa?: boolean } = {}
): Promise<Lista> {
  if (!nombre.trim()) throw new Error(m.dom_lista_necesita_nombre());
  const [creada] = await db.insert(lista).values({
    propietarioId: usuarioId,
    nombre: nombre.trim(),
    descripcion: opciones.descripcion ?? null,
    visibilidad: opciones.visibilidad ?? 'privada',
    colaborativa: opciones.colaborativa ?? false
  }).returning();
  return creada;
}

/**
 * Determina si un usuario puede ver los detalles de una lista. Los admins
 * pueden abrir listas privadas directamente, pero NO aparecen en listasVisibles.
 * Esta asimetría es deliberada: acceso directo para moderación, sin exponer
 * listas privadas en índices navegables.
 */
function puedeVer(l: Lista, u: Usuario): boolean {
  return l.propietarioId === u.id || l.visibilidad === 'familia' || u.rol === 'admin';
}

/**
 * Regla que no vive en el esquema porque depende de quién ejecuta: solo el
 * propietario agrega ítems, salvo que la lista sea colaborativa. Una lista
 * privada no es colaborativa para nadie más, aunque tenga el flag puesto.
 */
function puedeAgregar(l: Lista, u: Usuario): boolean {
  if (l.propietarioId === u.id) return true;
  return l.colaborativa && l.visibilidad === 'familia';
}

async function cargar(listaId: number): Promise<Lista> {
  const [l] = await db.select().from(lista).where(eq(lista.id, listaId)).limit(1);
  if (!l) throw new Error(m.dom_lista_no_existe_2());
  return l;
}

export async function agregarALista(u: Usuario, listaId: number, obraId: number, comentario?: string) {
  const l = await cargar(listaId);

  // Dos negativas distintas a propósito, en este orden:
  //
  // 1. Si ni siquiera podés VER la lista (privada y ajena), la respuesta es la
  //    misma que si el id no existiera — igual que en `quitarDeLista`. Un
  //    mensaje propio para "existe pero no es tuya" convertía esta función en
  //    un oráculo de existencia de ids: probando 1, 2, 3… se podía averiguar
  //    cuántas listas privadas hay en el sistema.
  // 2. Si la lista SÍ es visible (familiar, o propia) pero no acepta
  //    escrituras tuyas porque no es colaborativa, ahí el mensaje concreto es
  //    lo correcto: su existencia ya es pública para vos (aparece en
  //    `listasVisibles`), y esconderla detrás de "no existe" sería mentir.
  if (!puedeVer(l, u)) throw new Error(m.dom_lista_no_existe_2());
  if (!puedeAgregar(l, u)) throw new Error(m.dom_lista_no_podes_agregar());

  await db.insert(listaItem)
    .values({ listaId, obraId, agregadoPor: u.id, comentario: comentario ?? null })
    .onConflictDoNothing();
}

export async function quitarDeLista(u: Usuario, listaId: number, obraId: number) {
  const l = await cargar(listaId);
  if (!puedeVer(l, u)) throw new Error(m.dom_lista_no_existe_2());

  const [item] = await db.select().from(listaItem)
    .where(and(eq(listaItem.listaId, listaId), eq(listaItem.obraId, obraId))).limit(1);
  if (!item) throw new Error(m.dom_libro_no_esta_en_lista());

  const propio = item.agregadoPor === u.id;
  if (!propio && l.propietarioId !== u.id && u.rol !== 'admin') {
    throw new Error(m.dom_lista_solo_los_tuyos());
  }

  await db.delete(listaItem)
    .where(and(eq(listaItem.listaId, listaId), eq(listaItem.obraId, obraId)));
}

export async function listasVisibles(paraUsuarioId: number): Promise<Lista[]> {
  return db.select().from(lista)
    .where(or(eq(lista.propietarioId, paraUsuarioId), eq(lista.visibilidad, 'familia')))
    .orderBy(asc(lista.nombre));
}

export async function verLista(u: Usuario, listaId: number) {
  const l = await cargar(listaId);
  if (!puedeVer(l, u)) return null;

  // La MISMA forma que devuelve `buscarTexto`, más quién lo agregó y su
  // comentario. Antes esto traía solo (obraId, titulo, comentario,
  // agregadoPor), así que la pantalla no podía dibujar la ficha del sistema y
  // terminaba en un renglón de texto: el mismo libro que en /buscar se ve con
  // tapa, autor y estado, dentro de una lista parecía otra cosa.
  //
  // Se elige UNA edición por obra —la de menor id— porque la lista apunta a la
  // obra y la ficha necesita una edición concreta para la portada y para los
  // sellos de formato.
  const filas = await db.execute(sql`
    select
      o.id                                        as "obraId",
      e.id                                        as "edicionId",
      coalesce(e.titulo, o.titulo_canonico)       as titulo,
      coalesce(e.idioma, 'spa')                   as idioma,
      e.anio                                      as anio,
      e.paginas                                   as paginas,
      coalesce(string_agg(distinct a.nombre, ', '), '') as autores,
      bool_or(ej.tipo = 'fisico')                 as "tieneFisico",
      bool_or(ej.tipo = 'digital')                as "tieneDigital",
      (e.portada_ruta is not null or e.portada_externa_ruta is not null) as "tienePortada",
      li.comentario                               as comentario,
      u.nombre                                    as "agregadoPor",
      li.orden                                    as orden
    from lista_item li
    join obra o on o.id = li.obra_id
    join usuario u on u.id = li.agregado_por
    left join lateral (
      select * from edicion ed where ed.obra_id = o.id order by ed.id limit 1
    ) e on true
    left join obra_autor oa on oa.obra_id = o.id
    left join autor a on a.id = oa.autor_id
    left join ejemplar ej on ej.edicion_id = e.id
    where li.lista_id = ${listaId}
    group by o.id, e.id, e.titulo, e.idioma, e.anio, e.paginas, e.portada_ruta, e.portada_externa_ruta,
             li.comentario, u.nombre, li.orden, o.titulo_canonico
    order by li.orden asc, o.titulo_canonico asc
  `);

  const items = filas.map((f) => ({
    obraId: Number(f.obraId),
    // Una obra sin ediciones no debería existir, pero si pasa, la ficha tiene
    // que poder dibujarse igual: sin edición no hay portada ni formatos.
    edicionId: f.edicionId === null ? 0 : Number(f.edicionId),
    titulo: String(f.titulo),
    idioma: String(f.idioma),
    anio: f.anio === null ? null : Number(f.anio),
    paginas: f.paginas === null ? null : Number(f.paginas),
    autores: String(f.autores ?? ''),
    puntuacion: 0,
    tieneFisico: f.tieneFisico === true,
    tieneDigital: f.tieneDigital === true,
    tienePortada: f.tienePortada === true,
    comentario: f.comentario === null ? null : String(f.comentario),
    agregadoPor: String(f.agregadoPor)
  }));

  return { lista: l, items };
}

/**
 * La guarda de propiedad, compartida por editar y por borrar.
 *
 * Ser colaborador NO alcanza: colaborar es agregar libros, no disponer de la
 * lista ajena. Un admin tampoco — administrar la instalación no lo vuelve
 * dueño de las listas de la familia.
 */
async function comoDuenio(u: Usuario, listaId: number): Promise<Lista> {
  const [l] = await db.select().from(lista).where(eq(lista.id, listaId)).limit(1);
  if (!l) throw new Error(m.dom_lista_no_existe_2());
  if (l.propietarioId !== u.id) throw new Error(m.dom_lista_solo_creador());
  return l;
}

/**
 * Borra la lista y devuelve la imagen que tenía, para que quien llama borre el
 * fichero: si no, queda huérfano en el volumen para siempre.
 *
 * Los ítems se van solos por la cascada de `lista_item.lista_id`, que ya
 * estaba y que es correcta: borrar tu lista es querer borrar sus ítems.
 */
export async function borrarLista(u: Usuario, listaId: number): Promise<{ imagenRuta: string | null }> {
  const l = await comoDuenio(u, listaId);
  await db.delete(lista).where(eq(lista.id, listaId));
  return { imagenRuta: l.imagenRuta };
}

/**
 * Qué se destruye al borrar, para que el aviso lo diga con números concretos.
 * En una lista colaborativa lo que se pierde es trabajo de otra persona, y
 * decirlo en abstracto no da con qué decidir.
 */
export async function resumenBorrado(listaId: number, propietarioId: number): Promise<{
  items: number; deOtros: number; nombresDeOtros: string[];
}> {
  const filas = await db.execute(sql`
    select
      count(*)                                                    as items,
      count(*) filter (where li.agregado_por <> ${propietarioId}) as "deOtros",
      coalesce(array_agg(distinct u.nombre)
        filter (where li.agregado_por <> ${propietarioId}), '{}') as "nombresDeOtros"
    from lista_item li
    join usuario u on u.id = li.agregado_por
    where li.lista_id = ${listaId}
  `);
  const f = filas[0];
  return {
    items: Number(f?.items ?? 0),
    deOtros: Number(f?.deOtros ?? 0),
    nombresDeOtros: (f?.nombresDeOtros as string[]) ?? []
  };
}

export async function etiquetasDeLista(listaId: number): Promise<EtiquetaLista[]> {
  return db.select({
    id: etiquetaLista.id, nombre: etiquetaLista.nombre, nombreNorm: etiquetaLista.nombreNorm
  })
    .from(listaEtiqueta)
    .innerJoin(etiquetaLista, eq(etiquetaLista.id, listaEtiqueta.etiquetaId))
    .where(eq(listaEtiqueta.listaId, listaId))
    .orderBy(asc(etiquetaLista.nombre));
}

/** Minúsculas y sin acentos, igual que el resto del catálogo. */
function normalizarEtiqueta(bruto: string): string {
  return bruto.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

/**
 * Edita los campos de una lista.
 *
 * Las etiquetas se REEMPLAZAN, no se acumulan: el formulario manda el conjunto
 * entero, así que quitar una es no mandarla.
 *
 * Visibilidad y colaborativa se pueden cambiar además del nombre y la
 * descripción. Poder fijarlas al crear y no tocarlas nunca dejaba una lista
 * marcada privada por error atrapada para siempre.
 */
export async function editarLista(
  u: Usuario,
  listaId: number,
  campos: {
    nombre: string;
    descripcion?: string | null;
    visibilidad?: Visibilidad;
    colaborativa?: boolean;
    etiquetas?: string[];
  }
): Promise<Lista> {
  await comoDuenio(u, listaId);

  const nombre = campos.nombre.trim();
  if (!nombre) throw new Error(m.dom_lista_necesita_nombre());

  const [actualizada] = await db.update(lista).set({
    nombre,
    descripcion: campos.descripcion?.trim() || null,
    ...(campos.visibilidad ? { visibilidad: campos.visibilidad } : {}),
    ...(campos.colaborativa === undefined ? {} : { colaborativa: campos.colaborativa })
  }).where(eq(lista.id, listaId)).returning();

  if (campos.etiquetas) {
    await db.delete(listaEtiqueta).where(eq(listaEtiqueta.listaId, listaId));
    for (const cruda of campos.etiquetas) {
      const nombreEtiqueta = cruda.trim();
      if (!nombreEtiqueta) continue;

      // El `onConflictDoUpdate` sobre el normalizado es lo que hace que
      // «Regalos» y «regalos» sean la misma fila. El `set` reescribe el
      // normalizado con su mismo valor: es un no-op que existe solo para que
      // el RETURNING devuelva la fila cuando ya estaba, cosa que
      // `onConflictDoNothing` no hace.
      const norm = normalizarEtiqueta(nombreEtiqueta);
      const [e] = await db.insert(etiquetaLista)
        .values({ nombre: nombreEtiqueta, nombreNorm: norm })
        .onConflictDoUpdate({ target: etiquetaLista.nombreNorm, set: { nombreNorm: norm } })
        .returning();

      await db.insert(listaEtiqueta)
        .values({ listaId, etiquetaId: e.id })
        .onConflictDoNothing();
    }
  }

  return actualizada;
}

/**
 * Las listas visibles para este usuario en las que YA está una obra.
 *
 * Sirve para dos cosas en la ficha: mostrar el bloque «En listas» —hoy se
 * puede agregar un libro a una lista y después, desde el libro, no hay forma
 * de saberlo— y para que el desplegable de «Agregar a una lista» ofrezca solo
 * las que faltan.
 *
 * Misma regla de visibilidad que `listasVisibles`: las propias y las
 * familiares. Una lista privada ajena que contenga esta obra no se nombra.
 */
export async function listasDeObra(paraUsuarioId: number, obraId: number): Promise<Lista[]> {
  return db.select().from(lista)
    .innerJoin(listaItem, eq(listaItem.listaId, lista.id))
    .where(and(
      eq(listaItem.obraId, obraId),
      or(eq(lista.propietarioId, paraUsuarioId), eq(lista.visibilidad, 'familia'))
    ))
    .orderBy(asc(lista.nombre))
    .then((filas) => filas.map((f) => f.lista));
}
