import { and, eq, sql } from 'drizzle-orm';
import { m } from '$lib/paraglide/messages.js';
import { db } from '../db';
import { resena } from '../db/schema';
import type { Usuario } from '../auth/session';

/**
 * El mismo tope que `recomendaciones.ts` le pone a su mensaje. Es a propósito el
 * mismo número: las dos cosas son un párrafo que alguien escribe sobre un libro,
 * y dos límites distintos para lo mismo serían dos reglas que recordar.
 */
const TEXTO_MAX = 500;

/** Lo que la pantalla necesita de una reseña ajena o propia. */
export type ResenaDeObra = {
  usuarioId: number;
  nombre: string;
  avatar: string | null;
  puntaje: number;
  texto: string | null;
  creada: Date;
  actualizada: Date;
};

export type Promedio = { media: number; cuantas: number };

/**
 * Normaliza el texto de la reseña, o devuelve `null` si no escribió nada.
 *
 * `null` y no `''`: la columna admite ausencia, y un solo valor para «no hay
 * texto» le ahorra a cada pantalla tener que preguntar por los dos. Es al revés
 * que `recomendacion.mensaje`, que es obligatorio — allá el mensaje ES el envío;
 * acá exigirlo frenaría también el puntaje, que es lo barato y lo que llena el
 * promedio de las fichas.
 */
function textoValido(texto: string | null | undefined): string | null {
  const limpio = (texto ?? '').trim();
  if (!limpio) return null;
  if (limpio.length > TEXTO_MAX) {
    throw new Error(`La reseña no puede pasar de ${TEXTO_MAX} caracteres.`);
  }
  return limpio;
}

/**
 * Pone o corrige la reseña propia sobre una obra.
 *
 * Un UPSERT sobre `resena_usuario_obra_uq` y no un «leé, mirá si ya está,
 * insertá o actualizá»: ese par tiene una carrera con el doble envío que ningún
 * `select` previo cubre, y acá el índice único la resuelve en el motor. Es el
 * mismo razonamiento que dejó `lectura_abierta_uq` en su sitio.
 *
 * El rango se comprueba también acá, además del CHECK, por el motivo de siempre:
 * el CHECK impide el dato incoherente, esta línea produce un mensaje en español
 * en vez de «violates check constraint».
 *
 * Guardar sin texto sobre una reseña que SÍ lo tenía lo borra, y es lo correcto:
 * el diálogo llega con el texto anterior cargado, así que vaciarlo es un acto
 * deliberado.
 */
export async function puntuar(
  u: Usuario,
  datos: { obraId: number; puntaje: number; texto?: string | null }
): Promise<void> {
  if (!Number.isInteger(datos.puntaje) || datos.puntaje < 1 || datos.puntaje > 5) {
    throw new Error(m.dom_puntaje_rango());
  }
  const texto = textoValido(datos.texto);

  await db.insert(resena)
    .values({ usuarioId: u.id, obraId: datos.obraId, puntaje: datos.puntaje, texto })
    .onConflictDoUpdate({
      target: [resena.usuarioId, resena.obraId],
      set: { puntaje: datos.puntaje, texto, actualizada: new Date() }
    });
}

/**
 * Borra la reseña propia. Devuelve si había alguna que borrar.
 *
 * El `usuario_id` en el WHERE es la guarda, igual que en `marcarVista`: sin él,
 * un `obraId` cualquiera en el formulario borraría la reseña de otra persona.
 * Que no exista y que no sea tuya se contestan igual, porque desde la pantalla
 * son lo mismo — la reseña ya no está.
 *
 * Borra la fila entera y no pone el puntaje en cero, porque no existe el cero:
 * la columna es `NOT NULL` con CHECK de 1 a 5, y «no opiné» es la ausencia de
 * fila. Un cero sería una opinión pésima, que es otra cosa.
 */
export async function borrarResena(u: Usuario, obraId: number): Promise<boolean> {
  const borradas = await db.delete(resena)
    .where(and(eq(resena.usuarioId, u.id), eq(resena.obraId, obraId)))
    .returning({ id: resena.id });

  return borradas.length > 0;
}

/** La reseña propia sobre una obra, o `null`. */
export async function miResena(
  u: Usuario, obraId: number
): Promise<{ puntaje: number; texto: string | null } | null> {
  const [mia] = await db
    .select({ puntaje: resena.puntaje, texto: resena.texto })
    .from(resena)
    .where(and(eq(resena.usuarioId, u.id), eq(resena.obraId, obraId)))
    .limit(1);

  return mia ?? null;
}

/**
 * Todas las reseñas de una obra, nominativas.
 *
 * Las columnas de `usuario` van proyectadas de a una y nunca la fila entera, por
 * el mismo motivo que en `miembros.ts` y en `recomendaciones.ts`: esa trae el
 * hash de la contraseña, y todo lo que un `load` devuelve termina serializado en
 * el HTML.
 *
 * La propia primero y el resto por `actualizada desc`. La propia arriba porque
 * es la única sobre la que se puede hacer algo, y en una casa de cinco personas
 * buscarla entre las demás es un rastreo visual por una lista corta que igual no
 * hace falta.
 */
export async function resenasDeObra(obraId: number, propioId?: number): Promise<ResenaDeObra[]> {
  const filas = await db.execute(sql`
    select
      r.usuario_id  as "usuarioId",
      u.nombre      as nombre,
      u.avatar      as avatar,
      r.puntaje     as puntaje,
      r.texto       as texto,
      r.creada      as creada,
      r.actualizada as actualizada
    from resena r
    join usuario u on u.id = r.usuario_id
    where r.obra_id = ${obraId}
    order by (r.usuario_id = ${propioId ?? -1}) desc, r.actualizada desc
  `);

  return filas.map((f) => ({
    usuarioId: Number(f.usuarioId),
    nombre: String(f.nombre),
    avatar: f.avatar === null ? null : String(f.avatar),
    puntaje: Number(f.puntaje),
    texto: f.texto === null ? null : String(f.texto),
    creada: new Date(f.creada as string),
    actualizada: new Date(f.actualizada as string)
  }));
}

/** El promedio de la casa sobre una obra, o `null` si nadie la puntuó. */
export async function promedioDeObra(obraId: number): Promise<Promedio | null> {
  const [fila] = await db
    .select({
      media: sql<string>`avg(${resena.puntaje})`,
      cuantas: sql<number>`count(*)::int`
    })
    .from(resena)
    .where(eq(resena.obraId, obraId));

  if (!fila || fila.cuantas === 0) return null;
  return { media: Number(fila.media), cuantas: fila.cuantas };
}

/**
 * Le cuelga a cada ficha el promedio de su obra, EN LOTE.
 *
 * Una consulta por pantalla y no una por ficha. `/explorar` devuelve cien
 * resultados y `/buscar` hasta doscientos: preguntar el promedio ficha por ficha
 * serían doscientos viajes a la base para pintar doscientas filas de estrellas.
 *
 * Devuelve un array nuevo en vez de mutar el que llega, porque los `load` que lo
 * llaman devuelven ese mismo array a la pantalla y mutarlo a mitad de camino
 * esconde de dónde salió el dato.
 *
 * Genérico sobre `{ obraId }` y no sobre `ResultadoBusqueda` a secas: por acá
 * pasan también `LibroLeido` y los ítems de lista, que son esa forma más cosas.
 */
export async function conPromedio<T extends { obraId: number }>(
  filas: T[]
): Promise<(T & { resena: Promedio | null })[]> {
  if (filas.length === 0) return [];

  // Ids únicos: una obra con tres ediciones aparece tres veces en `/buscar`, y
  // repetirla en el `IN` no cambia el resultado pero alarga la consulta.
  const ids = [...new Set(filas.map((f) => f.obraId))];

  const agregados = await db
    .select({
      obraId: resena.obraId,
      media: sql<string>`avg(${resena.puntaje})`,
      cuantas: sql<number>`count(*)::int`
    })
    .from(resena)
    .where(sql`${resena.obraId} in ${ids}`)
    .groupBy(resena.obraId);

  const porObra = new Map<number, Promedio>(
    agregados.map((a) => [a.obraId, { media: Number(a.media), cuantas: a.cuantas }])
  );

  return filas.map((f) => ({ ...f, resena: porObra.get(f.obraId) ?? null }));
}
