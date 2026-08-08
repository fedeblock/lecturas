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
 * El origen que le corresponde a un alta según de dónde vino el libro.
 *
 * Solo la lectura de la biblioteca de Calibre (`leer-metadata.ts`) produce
 * tags que Calibre puede después retirar. Todo lo demás —el importador CSV, la
 * ingesta de escaneos, el alta manual— es trabajo de una persona, y se protege
 * como tal.
 */
export function origenDeFuente(fuente: string): OrigenTag {
  return fuente === 'calibre' ? 'calibre' : 'usuario';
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
