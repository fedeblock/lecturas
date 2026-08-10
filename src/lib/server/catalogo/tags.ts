import { eq } from 'drizzle-orm';
import { db } from '../db';
import { edicionTag, tag } from '../db/schema';

/**
 * Quién afirma un vínculo edición–tag.
 *
 * No es una etiqueta descriptiva: gobierna quién puede borrarlo. El sync de
 * Calibre solo se lleva por delante lo que él mismo puso, así que un tag del
 * enriquecimiento o del usuario sobrevive a que Calibre quite el suyo.
 */
export type OrigenTag = 'calibre' | 'enriquecimiento' | 'usuario';

const COLUMNA = {
  calibre: 'deCalibre',
  enriquecimiento: 'deEnriquecimiento',
  usuario: 'deUsuario'
} as const;

/**
 * Las fuentes en las que hay una persona decidiendo. `de_usuario` es la
 * protección más fuerte del modelo —nada la retira automáticamente— así que se
 * da por lista explícita y no por descarte.
 *
 * `LibroEntrante.fuente` no se puede tipar como unión de literales: dos de sus
 * productores —`confirmacion.ts` y `revision.ts`— lo deserializan de un payload
 * JSON guardado, así que el compilador no tendría nada que comprobar. La
 * garantía tiene que ser de ejecución, y este es el sitio.
 */
const FUENTES_DE_PERSONA = new Set(['csv', 'manual', 'scan-sin-metadata']);

/**
 * El origen que le corresponde a un alta según de dónde vino el libro.
 *
 * Solo la lectura de la biblioteca de Calibre (`leer-metadata.ts`) produce tags
 * que Calibre puede después retirar.
 *
 * Lo que no es ni Calibre ni una persona cae en `enriquecimiento`, y no en
 * `usuario` por descarte: por `altaLibro` pasan también las altas confirmadas
 * desde un proveedor bibliográfico, que llegan con `fuente: 'google-books'`,
 * `'open-library'`, `'inventaire'` o `'goodreads'` (`confirmacion.ts:36`). Hoy
 * ninguna trae tags —`resultadoDeConfirmacion` no los copia— así que esto no
 * cambia ni un vínculo; el día que los traiga, quedarían marcados como escritos
 * a mano y ni Calibre ni el enriquecimiento podrían volver a tocarlos.
 */
export function origenDeFuente(fuente: string): OrigenTag {
  if (fuente === 'calibre') return 'calibre';
  return FUENTES_DE_PERSONA.has(fuente) ? 'usuario' : 'enriquecimiento';
}

/** Acepta tanto `db` como una transacción. */
type Ejecutor = Pick<typeof db, 'select' | 'insert'>;

/** El id del tag con ese nombre, creándolo si hace falta. */
export async function idDeTag(nombre: string, ejecutor: Ejecutor = db): Promise<number> {
  const [existente] = await ejecutor.select({ id: tag.id }).from(tag)
    .where(eq(tag.nombre, nombre)).limit(1);
  if (existente) return existente.id;
  const [creado] = await ejecutor.insert(tag).values({ nombre })
    .onConflictDoNothing()
    .returning({ id: tag.id });
  if (creado) return creado.id;
  // Otra corrida lo creó entre el select y el insert. Existe seguro.
  const [ahora] = await ejecutor.select({ id: tag.id }).from(tag)
    .where(eq(tag.nombre, nombre)).limit(1);
  return ahora.id;
}

/**
 * Vincula el tag a la edición dejando constancia de quién lo afirma.
 *
 * Sobre un vínculo que ya existe **marca igual su origen**, y esto es lo
 * importante: con `onConflictDoNothing` la afirmación del segundo origen se
 * perdía en silencio, y el tag moría en cuanto el primero lo quitara.
 */
export async function vincularTag(
  edicionId: number, nombre: string, origen: OrigenTag, ejecutor: Ejecutor = db
): Promise<void> {
  const marca = { [COLUMNA[origen]]: true };
  await ejecutor.insert(edicionTag)
    .values({ edicionId, tagId: await idDeTag(nombre, ejecutor), ...marca })
    .onConflictDoUpdate({
      target: [edicionTag.edicionId, edicionTag.tagId],
      set: marca
    });
}
