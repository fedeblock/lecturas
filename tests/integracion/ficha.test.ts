import { describe, it, expect, beforeEach } from 'vitest';
import { db } from '../../src/lib/server/db';
import { obra, edicion, autor, obraAutor, tag, edicionTag } from '../../src/lib/server/db/schema';
import { obtenerFicha } from '../../src/lib/server/catalogo/ficha';
import { limpiarTablas } from '../ayudas/db';

/** Una obra con una edición y un autor. Devuelve los ids para enlazarlos. */
async function sembrarObraConAutor() {
  const [o] = await db.insert(obra)
    .values({ tituloCanonico: 'Rayuela', tituloNorm: 'rayuela' }).returning();
  const [a] = await db.insert(autor)
    .values({ nombre: 'Julio Cortázar', nombreNorm: 'julio cortazar' }).returning();
  await db.insert(obraAutor).values({ obraId: o.id, autorId: a.id });
  const [e] = await db.insert(edicion).values({
    obraId: o.id, titulo: 'Rayuela', tituloNorm: 'rayuela', idioma: 'spa'
  }).returning();
  return { obraId: o.id, edicionId: e.id, autorId: a.id };
}

async function etiquetar(edicionId: number, nombres: string[]) {
  for (const nombre of nombres) {
    const [t] = await db.insert(tag).values({ nombre })
      .onConflictDoUpdate({ target: tag.nombre, set: { nombre } }).returning();
    await db.insert(edicionTag).values({ edicionId, tagId: t.id }).onConflictDoNothing();
  }
}

describe('obtenerFicha', () => {
  beforeEach(limpiarTablas);

  // La ficha no expone `portadaRuta`: es una ruta del sistema de ficheros del
  // servidor y no tiene por qué salir al cliente. Lo que la página necesita
  // saber es solo si hay portada, para no emitir un <img> hacia un 404.
  it('dice si la edición tiene portada, sin filtrar la ruta', async () => {
    const [o] = await db.insert(obra)
      .values({ tituloCanonico: 'Dune', tituloNorm: 'dune' }).returning();
    await db.insert(edicion).values({
      obraId: o.id, titulo: 'Con tapa', tituloNorm: 'con tapa', idioma: 'spa',
      portadaRuta: 'Frank Herbert/Dune (1)/cover.jpg'
    });
    await db.insert(edicion).values({
      obraId: o.id, titulo: 'Sin tapa', tituloNorm: 'sin tapa', idioma: 'eng'
    });

    const ficha = await obtenerFicha(o.id);
    const con = ficha!.ediciones.find((e) => e.titulo === 'Con tapa')!;
    const sin = ficha!.ediciones.find((e) => e.titulo === 'Sin tapa')!;

    expect(con.tienePortada).toBe(true);
    expect(sin.tienePortada).toBe(false);
    expect(con).not.toHaveProperty('portadaRuta');
  });

  it('considera portada una imagen externa sin exponer su ruta de almacenamiento', async () => {
    const [o] = await db.insert(obra)
      .values({ tituloCanonico: 'Dune', tituloNorm: 'dune' }).returning();
    await db.insert(edicion).values({
      obraId: o.id, titulo: 'Dune', tituloNorm: 'dune', idioma: 'eng',
      portadaExternaRuta: 'a'.repeat(64) + '.webp'
    });

    const ficha = await obtenerFicha(o.id);

    expect(ficha!.ediciones[0].tienePortada).toBe(true);
    expect(ficha!.ediciones[0]).not.toHaveProperty('portadaExternaRuta');
  });

  it('devuelve los autores con su id, para poder enlazarlos', async () => {
    // La ficha enlaza cada autor a /explorar/autor/[id]: con solo el nombre
    // habría que volver a buscarlo por texto, que es ambiguo entre homónimos.
    const { obraId, autorId } = await sembrarObraConAutor();
    const ficha = await obtenerFicha(obraId);
    expect(ficha!.autores).toEqual([{ id: autorId, nombre: 'Julio Cortázar' }]);
  });

  it('devuelve las etiquetas de cada edición', async () => {
    const { obraId, edicionId } = await sembrarObraConAutor();
    await etiquetar(edicionId, ['Novela', 'Realismo mágico']);
    const ficha = await obtenerFicha(obraId);
    expect(ficha!.ediciones[0].etiquetas.map((t) => t.nombre)).toEqual(['Novela', 'Realismo mágico']);
    expect(ficha!.ediciones[0].etiquetas[0].id).toBeGreaterThan(0);
  });

  it('devuelve una lista vacía de etiquetas si la edición no tiene ninguna', async () => {
    const { obraId } = await sembrarObraConAutor();
    const ficha = await obtenerFicha(obraId);
    expect(ficha!.ediciones[0].etiquetas).toEqual([]);
  });

  it('no mezcla las etiquetas entre ediciones de la misma obra', async () => {
    // Las etiquetas se piden en una sola consulta para toda la obra y se
    // reparten en memoria: si el filtro por edicionId fallara, las dos
    // ediciones mostrarían la unión de las dos listas.
    const { obraId, edicionId } = await sembrarObraConAutor();
    const [otra] = await db.insert(edicion).values({
      obraId, titulo: 'Hopscotch', tituloNorm: 'hopscotch', idioma: 'eng'
    }).returning();

    await etiquetar(edicionId, ['Novela']);
    await etiquetar(otra.id, ['Fiction']);

    const ficha = await obtenerFicha(obraId);
    const es = ficha!.ediciones.find((e) => e.idioma === 'spa')!;
    const en = ficha!.ediciones.find((e) => e.idioma === 'eng')!;
    expect(es.etiquetas.map((t) => t.nombre)).toEqual(['Novela']);
    expect(en.etiquetas.map((t) => t.nombre)).toEqual(['Fiction']);
  });
});
