import { and, asc, eq, isNull } from 'drizzle-orm';
import { m } from '$lib/paraglide/messages.js';
import { db } from '../db';
import { edicion, propuestaEnriquecimiento } from '../db/schema';
import { normalizarTitulo } from '../catalogo/normalizar';
import { vincularTag } from '../catalogo/tags';
import { encolarIndexacionSemantica } from '../busqueda/cola-indexacion';
import type { PropuestaBibliografica, ResultadoFuenteBibliografica } from './tipos';

type CampoPropuesta = keyof PropuestaBibliografica;
const CAMPOS_EDITABLES: CampoPropuesta[] = ['titulo', 'idioma', 'editorial', 'anio', 'paginas', 'sinopsis', 'tags'];

function esCampoEditable(campo: string): campo is CampoPropuesta {
  return CAMPOS_EDITABLES.includes(campo as CampoPropuesta);
}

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
      const aplicados = new Set(Object.keys(existente.camposAplicados));
      const propuesta = Object.fromEntries(Object.entries(resultado.propuesta)
        .filter(([campo]) => !aplicados.has(campo))) as PropuestaBibliografica;
      const [actualizada] = await db.update(propuestaEnriquecimiento).set({
        propuesta, portadaUrl: resultado.portadaUrl, actualizado: new Date()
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

/**
 * Aplica sólo los campos indicados y deja el resto pendiente de revisión.
 * No llama a proveedores ni calcula embeddings: deja la edición en la cola
 * durable para que el worker la reindexe fuera de esta transacción.
 */
export async function aplicarCamposPropuesta(id: number, campos: CampoPropuesta[]) {
  const [fila] = await db.select().from(propuestaEnriquecimiento).where(eq(propuestaEnriquecimiento.id, id)).limit(1);
  if (!fila || fila.estado !== 'pendiente') throw new Error(m.dom_propuesta_no_pendiente());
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
    if (aplicar.tags) {
      // Marca `de_enriquecimiento` aunque el vínculo ya exista. Antes era un
      // `onConflictDoNothing`: sobre un tag que Calibre ya había puesto, esta
      // afirmación se descartaba en silencio y el tag moría en cuanto Calibre
      // lo quitara, aunque una persona lo hubiera aprobado acá.
      for (const nombre of aplicar.tags.map((n) => n.trim()).filter(Boolean)) {
        await vincularTag(fila.edicionId, nombre, 'enriquecimiento', tx);
      }
    }
    await tx.update(propuestaEnriquecimiento).set({
      propuesta: restantes,
      camposAplicados: { ...fila.camposAplicados, ...aplicar },
      estado: Object.keys(restantes).some(esCampoEditable) ? 'pendiente' : 'aplicada',
      actualizado: new Date()
    }).where(eq(propuestaEnriquecimiento.id, id));
    await encolarIndexacionSemantica([fila.edicionId], tx);
  });
}

export async function rechazarPropuesta(id: number) {
  const [rechazada] = await db.update(propuestaEnriquecimiento).set({
    estado: 'rechazada',
    actualizado: new Date()
  }).where(and(
    eq(propuestaEnriquecimiento.id, id),
    eq(propuestaEnriquecimiento.estado, 'pendiente')
  )).returning({ id: propuestaEnriquecimiento.id });
  if (!rechazada) throw new Error(m.dom_propuesta_no_pendiente());
}
