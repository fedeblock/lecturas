import { and, asc, eq, inArray, max, sql } from 'drizzle-orm';
import { db } from '../db';
import { ejemplar, sitio, type Sitio } from '../db/schema';
import { exigirModificarEjemplar } from '../auth/permisos';
import type { Usuario } from '../auth/session';

const NOMBRE_MAX = 120;

/**
 * Los sitios de una localización, en el orden en que se crearon.
 *
 * El filtro por `localizacionId` NO es una guarda de seguridad — en esta aplicación
 * `localizacion` no es un límite de seguridad y todas las cuentas ven todos los
 * libros y todas los sitios. Es correctitud: el desplegable de "Mover"
 * tiene que ofrecer estantes de la casa donde está el libro, no de otra.
 */
export function sitiosDeLocalizacion(localizacionId: number): Promise<Sitio[]> {
  return db.select().from(sitio)
    .where(eq(sitio.localizacionId, localizacionId))
    .orderBy(asc(sitio.orden), asc(sitio.nombre));
}

/**
 * Lo mismo, más cuántos ejemplares hay en cada una. Es lo que convierte la
 * pantalla de sitios en algo que se puede leer: sin el conteo, renombrar
 * un estante es a ciegas — no se ve cuál es el que tiene los libros.
 */
export async function sitiosConConteo(localizacionId: number) {
  return db.select({
    id: sitio.id,
    nombre: sitio.nombre,
    orden: sitio.orden,
    ejemplares: sql<number>`count(${ejemplar.id})::int`
  })
    .from(sitio)
    .leftJoin(ejemplar, eq(ejemplar.sitioId, sitio.id))
    .where(eq(sitio.localizacionId, localizacionId))
    .groupBy(sitio.id)
    .orderBy(asc(sitio.orden), asc(sitio.nombre));
}

/**
 * Si un sitio existe y es de la localización indicado. Lo usan las pantallas que
 * reciben un `sitioId` por formulario: un id de otra casa pasa cualquier
 * validación de "entero positivo" y dejaría libros apuntando a un estante
 * ajeno. Es correctitud, no seguridad: todas las cuentas ven todas las
 * sitios, pero un libro de esta casa no está en el estante de otra.
 */
export async function esSitioDeLocalizacion(localizacionId: number, sitioId: number): Promise<boolean> {
  const [fila] = await db.select({ id: sitio.id }).from(sitio)
    .where(and(eq(sitio.id, sitioId), eq(sitio.localizacionId, localizacionId)))
    .limit(1);
  return Boolean(fila);
}

function nombreValido(nombre: string): string {
  const limpio = nombre.trim().replace(/\s+/g, ' ');
  if (!limpio) throw new Error('El sitio necesita un nombre.');
  if (limpio.length > NOMBRE_MAX) {
    throw new Error(`El nombre no puede pasar de ${NOMBRE_MAX} caracteres.`);
  }
  return limpio;
}

/**
 * Dos estantes con el mismo nombre en la misma casa no son un conflicto para
 * el motor (no hay índice único sobre `(localizacion_id, nombre)`), pero sí para una
 * persona: el desplegable de "Mover" mostraría dos «Living, estante 3»
 * indistinguibles. Se rechaza acá, comparando sin distinguir mayúsculas ni
 * espacios de más, que es como los compara quien los lee.
 */
async function exigirNombreLibre(localizacionId: number, nombre: string, exceptoId?: number) {
  const [choque] = await db.select({ id: sitio.id }).from(sitio)
    .where(and(eq(sitio.localizacionId, localizacionId), sql`lower(${sitio.nombre}) = lower(${nombre})`))
    .limit(1);
  if (choque && choque.id !== exceptoId) {
    throw new Error(`Ya hay un sitio que se llama «${nombre}».`);
  }
}

export async function crearSitio(u: Usuario, nombre: string): Promise<Sitio> {
  const limpio = nombreValido(nombre);
  await exigirNombreLibre(u.localizacionId, limpio);

  // `orden` se asigna al final para que la lista quede en el orden en que se
  // fueron creando, que es el orden en que alguien recorre su casa cargando
  // estantes. Sin esto todas caerían en 0 y el desempate sería alfabético,
  // que no se parece a ninguna casa.
  const [{ ultimo } = { ultimo: null }] = await db
    .select({ ultimo: max(sitio.orden) })
    .from(sitio)
    .where(eq(sitio.localizacionId, u.localizacionId));

  const [creada] = await db.insert(sitio).values({
    localizacionId: u.localizacionId, nombre: limpio, orden: (ultimo ?? -1) + 1
  }).returning();
  return creada;
}

export async function renombrarSitio(
  u: Usuario, sitioId: number, nombre: string
): Promise<Sitio> {
  const limpio = nombreValido(nombre);

  const [actual] = await db.select().from(sitio)
    .where(and(eq(sitio.id, sitioId), eq(sitio.localizacionId, u.localizacionId)))
    .limit(1);
  // Mismo mensaje para "no existe" y "es de otra casa": renombrar el estante
  // de otra localización es un error de la aplicación, no una opción a explicar.
  if (!actual) throw new Error('No existe ese sitio.');

  await exigirNombreLibre(u.localizacionId, limpio, sitioId);

  // Renombrar y no borrar-y-recrear es deliberado: los ejemplares apuntan a
  // esta fila por id. Cambiarle el nombre conserva dónde está cada libro.
  const [renombrada] = await db.update(sitio)
    .set({ nombre: limpio }).where(eq(sitio.id, sitioId)).returning();
  return renombrada;
}

export async function moverEjemplar(u: Usuario, ejemplarId: number, sitioId: number) {
  await exigirModificarEjemplar(u, ejemplarId);

  const [actual] = await db.select().from(ejemplar).where(eq(ejemplar.id, ejemplarId)).limit(1);
  if (!actual) throw new Error('No existe ese ejemplar.');
  if (actual.tipo !== 'fisico') throw new Error('Solo los ejemplares físicos tienen sitio.');

  await db.update(ejemplar).set({ sitioId }).where(eq(ejemplar.id, ejemplarId));
}

/**
 * Asigna sitio a muchos ejemplares de una vez — el paso que cierra una
 * importación CSV, que llega sin sitio. Ignora en silencio los que no
 * son del usuario y devuelve cuántos movió realmente.
 */
export async function asignarSitioEnBloque(
  u: Usuario, ejemplarIds: number[], sitioId: number
): Promise<number> {
  if (ejemplarIds.length === 0) return 0;

  const condicion = u.rol === 'admin'
    ? and(inArray(ejemplar.id, ejemplarIds), eq(ejemplar.tipo, 'fisico'))
    : and(inArray(ejemplar.id, ejemplarIds), eq(ejemplar.tipo, 'fisico'), eq(ejemplar.propietarioId, u.id));

  const movidos = await db.update(ejemplar).set({ sitioId })
    .where(condicion).returning({ id: ejemplar.id });
  return movidos.length;
}
