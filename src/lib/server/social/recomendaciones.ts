import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import { m } from '$lib/paraglide/messages.js';
import { db } from '../db';
import { localizacion, obra, recomendacion, usuario } from '../db/schema';
import type { Usuario } from '../auth/session';

const MENSAJE_MAX = 500;

/**
 * A quién se le puede recomendar: CUALQUIER cuenta activa que no sea la propia,
 * con el nombre de su localización para agrupar el desplegable.
 *
 * Es la diferencia deliberada con `miembrosDeLocalizacion`, que alimenta el «¿a
 * quién?» de un préstamo: un libro físico se le da en la mano a alguien que está
 * ahí, y una recomendación es información — viaja. La localización acompaña como
 * rótulo del `<optgroup>` porque «Ana» de una casa y «Ana» de otra son dos
 * personas, y el desplegable tiene que dejar elegir a la correcta.
 *
 * Las columnas van proyectadas de a una y nunca la fila entera de `usuario`, por
 * el mismo motivo que en `miembros.ts`: esa trae el hash de la contraseña y todo
 * lo que un `load` devuelve termina serializado en el HTML.
 *
 * Las cuentas desactivadas NO aparecen: nadie va a leer un aviso que no puede
 * entrar a ver.
 */
export function destinatariosPosibles(u: Usuario) {
  return db
    .select({
      id: usuario.id,
      nombre: usuario.nombre,
      localizacionId: usuario.localizacionId,
      localizacionNombre: localizacion.nombre
    })
    .from(usuario)
    .innerJoin(localizacion, eq(localizacion.id, usuario.localizacionId))
    .where(and(eq(usuario.activo, true), sql`${usuario.id} <> ${u.id}`))
    .orderBy(asc(localizacion.nombre), asc(usuario.nombre));
}

function mensajeValido(mensaje: string): string {
  const limpio = mensaje.trim().replace(/\s+/g, ' ');
  // Obligatorio, y es una decisión de producto: una recomendación sin motivo no
  // aporta nada que el enlace de la ficha no diera gratis. Compartir es mandar el
  // enlace; recomendar es decir por qué.
  if (!limpio) throw new Error(m.dom_recomendar_motivo());
  if (limpio.length > MENSAJE_MAX) {
    throw new Error(`El mensaje no puede pasar de ${MENSAJE_MAX} caracteres.`);
  }
  return limpio;
}

/**
 * Recomienda una obra a alguien.
 *
 * Comprueba las tres cosas que pueden llegar mal de un formulario —que la obra
 * exista, que la cuenta exista y esté activa, que no sea uno mismo— antes de
 * insertar, para que el error salga por la pantalla y no por el motor. El CHECK y
 * las claves foráneas siguen ahí abajo como último recurso.
 */
export async function recomendar(
  u: Usuario,
  datos: { obraId: number; aUsuarioId: number; mensaje: string }
) {
  const mensaje = mensajeValido(datos.mensaje);

  if (datos.aUsuarioId === u.id) throw new Error(m.dom_no_recomendarte());

  const [existeObra] = await db.select({ id: obra.id }).from(obra)
    .where(eq(obra.id, datos.obraId)).limit(1);
  if (!existeObra) throw new Error(m.dom_obra_no_existe());

  const [destino] = await db.select({ id: usuario.id, nombre: usuario.nombre, activo: usuario.activo })
    .from(usuario).where(eq(usuario.id, datos.aUsuarioId)).limit(1);
  if (!destino || !destino.activo) throw new Error(m.dom_cuenta_no_existe());

  // El índice único parcial rechaza una segunda recomendación ABIERTA de la misma
  // obra a la misma persona. Se comprueba antes para poder decirlo con palabras:
  // el mensaje del motor sería «duplicate key value violates unique constraint».
  const [abierta] = await db.select({ id: recomendacion.id }).from(recomendacion)
    .where(and(
      eq(recomendacion.deUsuarioId, u.id),
      eq(recomendacion.aUsuarioId, datos.aUsuarioId),
      eq(recomendacion.obraId, datos.obraId),
      isNull(recomendacion.vistaEn)
    ))
    .limit(1);
  if (abierta) {
    throw new Error(`Ya se lo recomendaste a ${destino.nombre} y todavía no lo vio.`);
  }

  const [creada] = await db.insert(recomendacion).values({
    obraId: datos.obraId, deUsuarioId: u.id, aUsuarioId: datos.aUsuarioId, mensaje
  }).returning();

  return { recomendacion: creada, aQuien: destino.nombre };
}

export type RecomendacionRecibida = {
  id: number;
  obraId: number;
  edicionId: number;
  titulo: string;
  autor: string;
  mensaje: string;
  de: string;
  tienePortada: boolean;
};

/**
 * Lo que me recomendaron y todavía no marqué como visto — el punto 2 del
 * escritorio de §6.
 *
 * La edición que se elige para la portada es la PRIMERA de la obra que tenga una,
 * y si ninguna la tiene, la primera a secas: la ficha necesita un `edicionId` para
 * pedir `/portada/N/288`, y la obra no tiene portada propia. Es el mismo criterio
 * que usa la ficha de obra para su portada destacada.
 */
export async function recomendacionesPara(usuarioId: number): Promise<RecomendacionRecibida[]> {
  const filas = await db.execute(sql`
    select
      r.id                                              as id,
      r.obra_id                                         as "obraId",
      r.mensaje                                         as mensaje,
      quien.nombre                                      as de,
      port.id                                           as "edicionId",
      port.titulo                                       as titulo,
      coalesce(port.autores, '')                        as autor,
      port.tiene_portada                                as "tienePortada"
    from recomendacion r
    join usuario quien on quien.id = r.de_usuario_id
    join lateral (
      select
        e.id,
        e.titulo,
        (e.portada_ruta is not null or e.portada_externa_ruta is not null) as tiene_portada,
        (
          select string_agg(distinct a.nombre, ', ')
          from obra_autor oa join autor a on a.id = oa.autor_id
          where oa.obra_id = e.obra_id
        ) as autores
      from edicion e
      where e.obra_id = r.obra_id
      -- Con portada primero, y entre las que no la tienen, la más antigua: es
      -- estable entre cargas, que es lo que evita que la ficha cambie de tapa al
      -- refrescar.
      order by (e.portada_ruta is not null or e.portada_externa_ruta is not null) desc, e.id asc
      limit 1
    ) port on true
    where r.a_usuario_id = ${usuarioId}
      and r.vista_en is null
    order by r.creado desc
  `);

  return filas.map((f) => ({
    id: Number(f.id),
    obraId: Number(f.obraId),
    edicionId: Number(f.edicionId),
    titulo: String(f.titulo),
    autor: String(f.autor ?? ''),
    mensaje: String(f.mensaje),
    de: String(f.de),
    tienePortada: f.tienePortada === true
  }));
}

/**
 * La marca como vista quien la RECIBIÓ, y nadie más.
 *
 * El filtro por `a_usuario_id` es la guarda: sin él, un id de otra persona en el
 * formulario le sacaría el aviso del inicio a alguien más. No se distingue «no
 * existe» de «no es tuya» porque desde la pantalla las dos son lo mismo — el aviso
 * ya no está.
 *
 * Escribe la fecha en vez de borrar la fila, igual que devolver un préstamo
 * escribe `hasta`: que alguien recomendó algo no deja de ser cierto porque ya se
 * leyó el aviso, y esa fila es el material del sistema de recomendación futuro.
 *
 * Idempotente: volver a marcar una que ya estaba vista no mueve la fecha, porque
 * el `WHERE` exige `vista_en is null`. Dos clics rápidos no reescriben nada.
 */
export async function marcarVista(u: Usuario, recomendacionId: number): Promise<boolean> {
  const marcadas = await db.update(recomendacion)
    .set({ vistaEn: new Date() })
    .where(and(
      eq(recomendacion.id, recomendacionId),
      eq(recomendacion.aUsuarioId, u.id),
      isNull(recomendacion.vistaEn)
    ))
    .returning({ id: recomendacion.id });

  return marcadas.length > 0;
}
