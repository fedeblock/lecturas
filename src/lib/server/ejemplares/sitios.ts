import { and, asc, eq, inArray, max, ne, sql } from 'drizzle-orm';
import { m } from '$lib/paraglide/messages.js';
import { db } from '../db';
import { ejemplar, localizacion, sitio, type Sitio } from '../db/schema';
import { exigirModificarEjemplar } from '../auth/permisos';
import type { Usuario } from '../auth/session';

const NOMBRE_MAX = 120;

/**
 * Los sitios de una localización, en el orden en que se crearon.
 *
 * El filtro por `localizacionId` NO es una guarda de seguridad — en esta aplicación
 * `localizacion` no es un límite de seguridad y todas las cuentas ven todos los
 * libros y todos los sitios.
 *
 * Es para las pantallas que dan de alta un libro DONDE ESTÁ QUIEN LO CARGA: el
 * alta manual, el escaneo con la cámara, el lote de un CSV. Ahí ofrecer los
 * estantes de la oficina de otra persona es ruido.
 *
 * MOVER un libro es lo contrario y usa `sitiosAgrupados`: un libro sí pasa de la
 * casa a la consulta. El comentario que estaba acá decía que el desplegable de
 * «Mover» tenía que ofrecer solo los estantes de una localización; era una
 * decisión, no un hecho, y se revirtió.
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
 * Todos los sitios de la instalación, con el nombre de su localización.
 *
 * Es lo que ofrece «Mover»: un libro puede estar en cualquier lugar. Vivía en un
 * solo sitio de una sola localización porque el desplegable solo mostraba esos, no
 * porque el modelo lo impidiera — `moverEjemplar` nunca comprobó la localización.
 *
 * El orden es POR LOCALIZACIÓN primero y después por el de cada sitio, y no es
 * cosmético: el desplegable los agrupa con `<optgroup>`, y si las filas vinieran
 * intercaladas habría que abrir dos veces el mismo grupo.
 */
export function sitiosAgrupados() {
  return db.select({
    id: sitio.id,
    nombre: sitio.nombre,
    localizacionId: sitio.localizacionId,
    localizacionNombre: localizacion.nombre
  })
    .from(sitio)
    .innerJoin(localizacion, eq(localizacion.id, sitio.localizacionId))
    .orderBy(asc(localizacion.nombre), asc(sitio.orden), asc(sitio.nombre));
}

/**
 * Si un sitio existe y es de la localización indicada. Lo usan las pantallas que
 * dan de alta un libro donde está quien lo carga —alta manual, escaneo, lote de un
 * CSV—: ahí el desplegable ofrece una sola localización, así que un id de otra
 * significa un formulario manipulado o un error de programación, y las dos cosas
 * merecen un no.
 *
 * No la usa «Mover», que acepta cualquier sitio: ver `esSitio`.
 */
export async function esSitioDeLocalizacion(localizacionId: number, sitioId: number): Promise<boolean> {
  const [fila] = await db.select({ id: sitio.id }).from(sitio)
    .where(and(eq(sitio.id, sitioId), eq(sitio.localizacionId, localizacionId)))
    .limit(1);
  return Boolean(fila);
}

/** Si un sitio existe, sin más. Lo que necesita mover un libro a cualquier lugar. */
export async function esSitio(sitioId: number): Promise<boolean> {
  const [fila] = await db.select({ id: sitio.id }).from(sitio)
    .where(eq(sitio.id, sitioId)).limit(1);
  return Boolean(fila);
}

function nombreValido(nombre: string): string {
  const limpio = nombre.trim().replace(/\s+/g, ' ');
  if (!limpio) throw new Error(m.dom_sitio_necesita_nombre());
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

/**
 * Que la localización EXISTA. Y nada más.
 *
 * Antes exigía que fuera la propia salvo para un admin, y estaba mal por el mismo
 * motivo que ya está escrito tres veces en este módulo: **la localización no es un
 * límite de seguridad.** Todas las cuentas ven todos los libros y todos los sitios, y
 * desde que un ejemplar se mueve a cualquier lugar, un estante de la oficina es tan
 * usable por cualquiera como uno del living.
 *
 * Lo comprobó el uso real: una cuenta nueva no podía crear una localización ni, por
 * tanto, un estante donde poner sus propios libros. Estaba pidiendo un admin para
 * decir «tengo libros en otra casa».
 *
 * Lo que sigue atado a la propiedad es lo que siempre estuvo: quién puede MODIFICAR un
 * ejemplar. `borrarSitio` no deja sacar de su estante los libros de otra persona, y
 * eso no cambia.
 */
async function exigirLocalizacion(_u: Usuario, localizacionId: number) {
  const [existe] = await db.select({ id: localizacion.id }).from(localizacion)
    .where(eq(localizacion.id, localizacionId)).limit(1);
  if (!existe) throw new Error(m.dom_localizacion_no_existe());
}

/**
 * Un sitio que existe, o revienta.
 *
 * Ya no comprueba de quién es la localización, por lo que explica
 * `exigirLocalizacion`: no es un límite de seguridad y exigirlo dejaba a una cuenta
 * nueva sin poder ordenar sus propios libros.
 *
 * Lo que protege los libros de otra persona está en `borrarSitio`, que es la única
 * operación de este módulo capaz de moverlos.
 */
async function sitioModificable(_u: Usuario, sitioId: number): Promise<Sitio> {
  const [actual] = await db.select().from(sitio).where(eq(sitio.id, sitioId)).limit(1);
  if (!actual) throw new Error(m.dom_sitio_no_existe());
  return actual;
}

export async function crearSitio(
  u: Usuario, nombre: string, localizacionId = u.localizacionId
): Promise<Sitio> {
  await exigirLocalizacion(u, localizacionId);
  const limpio = nombreValido(nombre);
  await exigirNombreLibre(localizacionId, limpio);

  // `orden` se asigna al final para que la lista quede en el orden en que se
  // fueron creando, que es el orden en que alguien recorre su casa cargando
  // estantes. Sin esto todas caerían en 0 y el desempate sería alfabético,
  // que no se parece a ninguna casa.
  const [{ ultimo } = { ultimo: null }] = await db
    .select({ ultimo: max(sitio.orden) })
    .from(sitio)
    .where(eq(sitio.localizacionId, localizacionId));

  const [creada] = await db.insert(sitio).values({
    localizacionId, nombre: limpio, orden: (ultimo ?? -1) + 1
  }).returning();
  return creada;
}

export async function renombrarSitio(
  u: Usuario, sitioId: number, nombre: string
): Promise<Sitio> {
  const limpio = nombreValido(nombre);
  const actual = await sitioModificable(u, sitioId);
  await exigirNombreLibre(actual.localizacionId, limpio, sitioId);

  // Renombrar y no borrar-y-recrear es deliberado: los ejemplares apuntan a
  // esta fila por id. Cambiarle el nombre conserva dónde está cada libro.
  const [renombrada] = await db.update(sitio)
    .set({ nombre: limpio }).where(eq(sitio.id, sitioId)).returning();
  return renombrada;
}

/**
 * Mueve un ejemplar a CUALQUIER sitio, de cualquier localización.
 *
 * Que un libro pueda cruzar de la casa a la consulta es el caso real: alguien se
 * lleva un libro a la oficina y ahí se queda. La localización no interviene, y
 * nunca intervino acá — la restricción vivía en el desplegable, que solo ofrecía
 * una localización, y era eso lo que había que arreglar.
 *
 * Sí se comprueba que el sitio EXISTA: sin eso, un id inventado llegaba a la clave
 * foránea y el error del motor salía a la pantalla como «no se pudo mover».
 */
export async function moverEjemplar(u: Usuario, ejemplarId: number, sitioId: number) {
  await exigirModificarEjemplar(u, ejemplarId);

  const [actual] = await db.select().from(ejemplar).where(eq(ejemplar.id, ejemplarId)).limit(1);
  if (!actual) throw new Error(m.dom_ejemplar_no_existe_2());
  if (actual.tipo !== 'fisico') throw new Error(m.dom_solo_fisicos_tienen_sitio());
  if (!(await esSitio(sitioId))) throw new Error(m.dom_sitio_no_existe());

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

/**
 * Borra un sitio, decidiendo qué pasa con los libros que estaban en él.
 *
 * Es la única operación de este módulo que destruye una fila, y NO se puede hacer
 * a ciegas: `ejemplar.sitio_id` apunta acá, así que borrar sin decidir dejaría
 * cuarenta libros sin sitio de golpe y sin que nadie lo haya pedido.
 *
 * Por eso el destino es obligatorio cuando el sitio tiene algo dentro:
 *
 *   - `{ moverA: id }` — los libros pasan a otro sitio, de cualquier localización.
 *     Vaciar un estante ES mover libros, así que vale lo mismo que «Mover»: un
 *     libro puede estar en cualquier lugar.
 *   - `{ dejarSinSitio: true }` — quedan sin sitio, que es un estado válido: así
 *     entran los lotes de un CSV, que no traen estante.
 *
 * Un sitio vacío se borra sin decir nada más.
 */
export async function borrarSitio(
  u: Usuario,
  sitioId: number,
  destino: { moverA?: number; dejarSinSitio?: boolean } = {}
) {
  const actual = await sitioModificable(u, sitioId);

  const [{ cuantos } = { cuantos: 0 }] = await db
    .select({ cuantos: sql<number>`count(*)::int` })
    .from(ejemplar)
    .where(eq(ejemplar.sitioId, sitioId));

  // NINGÚN ejemplar ajeno se mueve por esta puerta.
  //
  // Faltaba, y era un agujero de verdad: el UPDATE de más abajo va por
  // `sitio_id` y no por propietario, así que cualquier miembro de la localización
  // podía vaciar un estante y con eso reescribir de dónde salen los cuarenta
  // libros de otra persona. Lo que se pierde es «Living, estante 3» de cada
  // ejemplar —el trabajo humano que la edición no tiene cómo reponer, el mismo
  // que justifica el `onDelete: 'restrict'` del esquema— y no se recupera desde
  // la aplicación, porque la fila del sitio ya no está.
  //
  // Las otras dos operaciones sobre el sitio de un ejemplar sí lo comprobaban:
  // `moverEjemplar` con `exigirModificarEjemplar`, y `asignarSitioEnBloque`
  // agregando `eq(ejemplar.propietarioId, u.id)` para los no-admin. Era un hueco,
  // no una excepción.
  //
  // Se RECHAZA en vez de mover solo los propios, que es lo que hace
  // `asignarSitioEnBloque`: ahí ignorar en silencio no rompe nada, pero acá el
  // borrado que viene después fallaría contra la clave foránea al quedar
  // ejemplares apuntando al sitio, y el error saldría por el motor y no por la
  // pantalla. Mejor decir qué falta.
  if (cuantos > 0 && u.rol !== 'admin') {
    const [{ ajenos } = { ajenos: 0 }] = await db
      .select({ ajenos: sql<number>`count(*)::int` })
      .from(ejemplar)
      .where(and(eq(ejemplar.sitioId, sitioId), ne(ejemplar.propietarioId, u.id)));

    if (ajenos > 0) {
      throw new Error(
        `«${actual.nombre}» tiene ${ajenos} ${ajenos === 1 ? 'ejemplar' : 'ejemplares'} ` +
        'de otra persona. Solo sus dueños pueden sacarlos de ahí.'
      );
    }
  }

  if (cuantos > 0 && !destino.dejarSinSitio && destino.moverA === undefined) {
    throw new Error(
      `«${actual.nombre}» tiene ${cuantos} ${cuantos === 1 ? 'ejemplar' : 'ejemplares'}. ` +
      'Decí a qué sitio van, o que queden sin sitio.'
    );
  }

  if (destino.moverA !== undefined) {
    if (destino.moverA === sitioId) throw new Error(m.dom_sitio_es_el_que_borras());
    if (!(await esSitio(destino.moverA))) throw new Error(m.dom_sitio_no_existe());
  }

  // Mover y borrar son un solo hecho: si se borra el sitio sin mover los libros,
  // la clave foránea aborta la petición y el sitio queda a medio borrar según el
  // motor. La transacción los ata.
  await db.transaction(async (tx) => {
    if (cuantos > 0) {
      await tx.update(ejemplar)
        .set({ sitioId: destino.moverA ?? null })
        .where(eq(ejemplar.sitioId, sitioId));
    }
    await tx.delete(sitio).where(eq(sitio.id, sitioId));
  });

  return { movidos: cuantos, aSitio: destino.moverA ?? null };
}
