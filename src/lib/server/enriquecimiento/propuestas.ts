import { and, asc, eq, isNull } from 'drizzle-orm';
import { db } from '../db';
import { edicion, propuestaEnriquecimiento, tag, edicionTag } from '../db/schema';
import { normalizarTitulo } from '../catalogo/normalizar';
import type { PropuestaBibliografica, ResultadoFuenteBibliografica } from './tipos';

type CampoPropuesta = keyof PropuestaBibliografica;
const CAMPOS_EDITABLES: CampoPropuesta[] = ['titulo', 'idioma', 'editorial', 'anio', 'paginas', 'sinopsis', 'tags'];

export async function guardarPropuesta(edicionId: number, resultado: ResultadoFuenteBibliografica) {
  const condicionClave = resultado.claveExterna === null
    ? isNull(propuestaEnriquecimiento.claveExterna)
    : eq(propuestaEnriquecimiento.claveExterna, resultado.claveExterna);
  const [existente] = await db.select().from(propuestaEnriquecimiento).where(and(
    eq(propuestaEnriquecimiento.edicionId, edicionId),
    eq(propuestaEnriquecimiento.proveedor, resultado.proveedor), condicionClave
  )).limit(1);
  if (existente) {
    if (existente.estado === 'pendiente') {
      const [actualizada] = await db.update(propuestaEnriquecimiento).set({
        propuesta: resultado.propuesta, portadaUrl: resultado.portadaUrl, actualizado: new Date()
      }).where(eq(propuestaEnriquecimiento.id, existente.id)).returning();
      return actualizada;
    }
    return existente;
  }
  const [fila] = await db.insert(propuestaEnriquecimiento).values({
    edicionId, proveedor: resultado.proveedor, claveExterna: resultado.claveExterna,
    portadaUrl: resultado.portadaUrl, propuesta: resultado.propuesta
  }).returning();
  return fila;
}

export async function propuestasDeEdicion(edicionId: number) {
  return db.select().from(propuestaEnriquecimiento)
    .where(eq(propuestaEnriquecimiento.edicionId, edicionId)).orderBy(asc(propuestaEnriquecimiento.id));
}

export async function propuestasPendientes(limite = 50) {
  return db.select({ propuesta: propuestaEnriquecimiento, titulo: edicion.titulo })
    .from(propuestaEnriquecimiento).innerJoin(edicion, eq(edicion.id, propuestaEnriquecimiento.edicionId))
    .where(eq(propuestaEnriquecimiento.estado, 'pendiente')).orderBy(asc(propuestaEnriquecimiento.id)).limit(limite);
}

async function aplicarTags(edicionId: number, nombres: string[]) {
  for (const nombre of nombres.map((n) => n.trim()).filter(Boolean)) {
    const [existente] = await db.select({ id: tag.id }).from(tag).where(eq(tag.nombre, nombre)).limit(1);
    const id = existente?.id ?? (await db.insert(tag).values({ nombre }).returning())[0].id;
    await db.insert(edicionTag).values({ edicionId, tagId: id }).onConflictDoNothing();
  }
}

/**
 * Aplica sólo los campos indicados y deja el resto pendiente de revisión.
 * No llama a proveedores ni reindexa: las huellas detectan el cambio canónico
 * en la siguiente indexación incremental o batch.
 */
export async function aplicarCamposPropuesta(id: number, campos: CampoPropuesta[]) {
  const [fila] = await db.select().from(propuestaEnriquecimiento).where(eq(propuestaEnriquecimiento.id, id)).limit(1);
  if (!fila || fila.estado !== 'pendiente') throw new Error('La propuesta ya no está pendiente.');
  const elegidos = campos.filter((campo) => CAMPOS_EDITABLES.includes(campo) && fila.propuesta[campo] !== undefined);
  if (elegidos.length === 0) return;
  const aplicar = Object.fromEntries(elegidos.map((campo) => [campo, fila.propuesta[campo]])) as PropuestaBibliografica;
  const restantes = Object.fromEntries(Object.entries(fila.propuesta).filter(([campo]) => !elegidos.includes(campo as CampoPropuesta))) as PropuestaBibliografica;
  const cambios: Partial<typeof edicion.$inferInsert> = { actualizado: new Date() };
  if (aplicar.titulo) {
    cambios.titulo = aplicar.titulo;
    cambios.tituloNorm = normalizarTitulo(aplicar.titulo);
  }
  if (aplicar.idioma) cambios.idioma = aplicar.idioma;
  if (aplicar.editorial !== undefined) cambios.editorial = aplicar.editorial;
  if (aplicar.anio !== undefined) cambios.anio = aplicar.anio;
  if (aplicar.paginas !== undefined) cambios.paginas = aplicar.paginas;
  if (aplicar.sinopsis !== undefined) cambios.sinopsis = aplicar.sinopsis;
  await db.transaction(async (tx) => {
    await tx.update(edicion).set(cambios).where(eq(edicion.id, fila.edicionId));
    if (aplicar.tags) await aplicarTags(fila.edicionId, aplicar.tags);
    await tx.update(propuestaEnriquecimiento).set({
      propuesta: restantes,
      camposAplicados: { ...fila.camposAplicados, ...aplicar },
      estado: Object.keys(restantes).length === 0 ? 'aplicada' : 'pendiente', actualizado: new Date()
    }).where(eq(propuestaEnriquecimiento.id, id));
  });
}
