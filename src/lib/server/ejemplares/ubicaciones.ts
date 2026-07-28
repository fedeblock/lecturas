import { and, asc, eq, inArray, max, sql } from 'drizzle-orm';
import { db } from '../db';
import { ejemplar, ubicacion, type Ubicacion } from '../db/schema';
import { exigirModificarEjemplar } from '../auth/permisos';
import type { Usuario } from '../auth/session';

const NOMBRE_MAX = 120;

/**
 * Las ubicaciones de un hogar, en el orden en que se crearon.
 *
 * El filtro por `hogarId` NO es una guarda de seguridad — en esta aplicación
 * `hogar` no es un límite de seguridad y todas las cuentas ven todos los
 * libros y todas las ubicaciones. Es correctitud: el desplegable de "Mover"
 * tiene que ofrecer estantes de la casa donde está el libro, no de otra.
 */
export function ubicacionesDelHogar(hogarId: number): Promise<Ubicacion[]> {
  return db.select().from(ubicacion)
    .where(eq(ubicacion.hogarId, hogarId))
    .orderBy(asc(ubicacion.orden), asc(ubicacion.nombre));
}

/**
 * Lo mismo, más cuántos ejemplares hay en cada una. Es lo que convierte la
 * pantalla de ubicaciones en algo que se puede leer: sin el conteo, renombrar
 * un estante es a ciegas — no se ve cuál es el que tiene los libros.
 */
export async function ubicacionesConConteo(hogarId: number) {
  return db.select({
    id: ubicacion.id,
    nombre: ubicacion.nombre,
    orden: ubicacion.orden,
    ejemplares: sql<number>`count(${ejemplar.id})::int`
  })
    .from(ubicacion)
    .leftJoin(ejemplar, eq(ejemplar.ubicacionId, ubicacion.id))
    .where(eq(ubicacion.hogarId, hogarId))
    .groupBy(ubicacion.id)
    .orderBy(asc(ubicacion.orden), asc(ubicacion.nombre));
}

/**
 * Si una ubicación existe y es del hogar indicado. Lo usan las pantallas que
 * reciben un `ubicacionId` por formulario: un id de otra casa pasa cualquier
 * validación de "entero positivo" y dejaría libros apuntando a un estante
 * ajeno. Es correctitud, no seguridad: todas las cuentas ven todas las
 * ubicaciones, pero un libro de esta casa no está en el estante de otra.
 */
export async function esUbicacionDelHogar(hogarId: number, ubicacionId: number): Promise<boolean> {
  const [fila] = await db.select({ id: ubicacion.id }).from(ubicacion)
    .where(and(eq(ubicacion.id, ubicacionId), eq(ubicacion.hogarId, hogarId)))
    .limit(1);
  return Boolean(fila);
}

function nombreValido(nombre: string): string {
  const limpio = nombre.trim().replace(/\s+/g, ' ');
  if (!limpio) throw new Error('La ubicación necesita un nombre.');
  if (limpio.length > NOMBRE_MAX) {
    throw new Error(`El nombre no puede pasar de ${NOMBRE_MAX} caracteres.`);
  }
  return limpio;
}

/**
 * Dos estantes con el mismo nombre en la misma casa no son un conflicto para
 * el motor (no hay índice único sobre `(hogar_id, nombre)`), pero sí para una
 * persona: el desplegable de "Mover" mostraría dos «Living, estante 3»
 * indistinguibles. Se rechaza acá, comparando sin distinguir mayúsculas ni
 * espacios de más, que es como los compara quien los lee.
 */
async function exigirNombreLibre(hogarId: number, nombre: string, exceptoId?: number) {
  const [choque] = await db.select({ id: ubicacion.id }).from(ubicacion)
    .where(and(eq(ubicacion.hogarId, hogarId), sql`lower(${ubicacion.nombre}) = lower(${nombre})`))
    .limit(1);
  if (choque && choque.id !== exceptoId) {
    throw new Error(`Ya hay una ubicación que se llama «${nombre}».`);
  }
}

export async function crearUbicacion(u: Usuario, nombre: string): Promise<Ubicacion> {
  const limpio = nombreValido(nombre);
  await exigirNombreLibre(u.hogarId, limpio);

  // `orden` se asigna al final para que la lista quede en el orden en que se
  // fueron creando, que es el orden en que alguien recorre su casa cargando
  // estantes. Sin esto todas caerían en 0 y el desempate sería alfabético,
  // que no se parece a ninguna casa.
  const [{ ultimo } = { ultimo: null }] = await db
    .select({ ultimo: max(ubicacion.orden) })
    .from(ubicacion)
    .where(eq(ubicacion.hogarId, u.hogarId));

  const [creada] = await db.insert(ubicacion).values({
    hogarId: u.hogarId, nombre: limpio, orden: (ultimo ?? -1) + 1
  }).returning();
  return creada;
}

export async function renombrarUbicacion(
  u: Usuario, ubicacionId: number, nombre: string
): Promise<Ubicacion> {
  const limpio = nombreValido(nombre);

  const [actual] = await db.select().from(ubicacion)
    .where(and(eq(ubicacion.id, ubicacionId), eq(ubicacion.hogarId, u.hogarId)))
    .limit(1);
  // Mismo mensaje para "no existe" y "es de otra casa": renombrar el estante
  // de otro hogar es un error de la aplicación, no una opción a explicar.
  if (!actual) throw new Error('No existe esa ubicación.');

  await exigirNombreLibre(u.hogarId, limpio, ubicacionId);

  // Renombrar y no borrar-y-recrear es deliberado: los ejemplares apuntan a
  // esta fila por id. Cambiarle el nombre conserva dónde está cada libro.
  const [renombrada] = await db.update(ubicacion)
    .set({ nombre: limpio }).where(eq(ubicacion.id, ubicacionId)).returning();
  return renombrada;
}

export async function moverEjemplar(u: Usuario, ejemplarId: number, ubicacionId: number) {
  await exigirModificarEjemplar(u, ejemplarId);

  const [actual] = await db.select().from(ejemplar).where(eq(ejemplar.id, ejemplarId)).limit(1);
  if (!actual) throw new Error('No existe ese ejemplar.');
  if (actual.tipo !== 'fisico') throw new Error('Solo los ejemplares físicos tienen ubicación.');

  await db.update(ejemplar).set({ ubicacionId }).where(eq(ejemplar.id, ejemplarId));
}

/**
 * Asigna ubicación a muchos ejemplares de una vez — el paso que cierra una
 * importación CSV, que llega sin ubicación. Ignora en silencio los que no
 * son del usuario y devuelve cuántos movió realmente.
 */
export async function asignarUbicacionEnBloque(
  u: Usuario, ejemplarIds: number[], ubicacionId: number
): Promise<number> {
  if (ejemplarIds.length === 0) return 0;

  const condicion = u.rol === 'admin'
    ? and(inArray(ejemplar.id, ejemplarIds), eq(ejemplar.tipo, 'fisico'))
    : and(inArray(ejemplar.id, ejemplarIds), eq(ejemplar.tipo, 'fisico'), eq(ejemplar.propietarioId, u.id));

  const movidos = await db.update(ejemplar).set({ ubicacionId })
    .where(condicion).returning({ id: ejemplar.id });
  return movidos.length;
}
