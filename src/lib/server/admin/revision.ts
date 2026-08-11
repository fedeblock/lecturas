import { eq } from 'drizzle-orm';
import { m } from '$lib/paraglide/messages.js';
import { db } from '../db';
import { revisionDuplicado, ejemplar, edicion, obra, obraAutor, autor } from '../db/schema';
import { normalizarTitulo, normalizarAutor } from '../catalogo/normalizar';
import { autoresDeObra } from '../catalogo/alta';
import type { LibroEntrante } from '../catalogo/resolver';

export async function revisionesPendientes() {
  // `creado` es la hora de inicio de la transacción: si un sync de Calibre
  // encola varias filas en una misma transacción, todas comparten el mismo
  // valor. `id` desempata para que el orden sea total y una futura paginación
  // no repita ni salte filas.
  return db.select().from(revisionDuplicado)
    .where(eq(revisionDuplicado.resuelto, false))
    .orderBy(revisionDuplicado.creado, revisionDuplicado.id);
}

export type Decision =
  | { tipo: 'fundir'; edicionId: number }
  | { tipo: 'separar' };

/**
 * Aplica la decisión humana sobre un caso ambiguo.
 *
 * "separar" crea una edición nueva. No puede llevar el ISBN en conflicto —
 * el índice único lo impide, y con razón: el ISBN estaba mal asignado en
 * origen. Se guarda sin ISBN y con nota de por qué.
 */
export async function resolverRevision(id: number, decision: Decision, propietarioId: number) {
  // Todo lo que sigue es un solo hecho: dar de alta la obra/edición (o el
  // ejemplar fundido) y marcar la revisión como resuelta. Si el proceso
  // muriera a mitad de camino sin transacción, quedaría una obra/edición
  // huérfana Y la revisión seguiría pendiente — un reintento crearía una
  // segunda huérfana. Mismo motivo que ató préstamo + estado del ejemplar
  // en ejemplares/prestamos.ts.
  await db.transaction(async (tx) => {
    // `for('update')` cierra la ventana entre leer y marcar "resuelto": dos
    // resoluciones concurrentes de la misma fila se serializan en vez de
    // que ambas la vean pendiente.
    const [caso] = await tx.select().from(revisionDuplicado)
      .where(eq(revisionDuplicado.id, id)).for('update').limit(1);

    if (!caso) throw new Error(m.dom_revision_no_existe());
    if (caso.resuelto) throw new Error(m.dom_revision_resuelta());

    const libro = caso.payload as LibroEntrante;

    if (decision.tipo === 'fundir') {
      const [destino] = await tx.select().from(edicion)
        .where(eq(edicion.id, decision.edicionId)).limit(1);
      if (!destino) throw new Error(m.dom_edicion_elegida_no_existe());

      // Un ejemplar físico: si el libro viniera de Calibre, el sync lo habría
      // creado con su calibre_book_id. Los casos en revisión siempre entran
      // como físicos, y el administrador puede ajustarlo después.
      await tx.insert(ejemplar).values({
        edicionId: destino.id, propietarioId, tipo: 'fisico'
      });
    } else {
      const [nuevaObra] = await tx.insert(obra).values({
        tituloCanonico: libro.titulo,
        tituloNorm: normalizarTitulo(libro.titulo)
      }).returning();

      for (const [i, nombre] of libro.autores.entries()) {
        const norm = normalizarAutor(nombre);
        const [existente] = await tx.select().from(autor).where(eq(autor.nombreNorm, norm)).limit(1);
        const autorIdFinal = existente?.id
          ?? (await tx.insert(autor).values({ nombre, nombreNorm: norm }).returning())[0].id;
        await tx.insert(obraAutor)
          .values({ obraId: nuevaObra.id, autorId: autorIdFinal, orden: i })
          .onConflictDoNothing();
      }

      const [nuevaEdicion] = await tx.insert(edicion).values({
        obraId: nuevaObra.id,
        titulo: libro.titulo,
        tituloNorm: normalizarTitulo(libro.titulo),
        idioma: libro.idioma,
        isbn13: null,
        editorial: libro.editorial ?? null,
        anio: libro.anio ?? null,
        sinopsis: libro.sinopsis ?? null,
        // El otro camino que crea ediciones, además de `crearEdicion` en
        // catalogo/alta.ts: sin esto, un libro separado a mano quedaría sin
        // autores buscables. Se lee dentro de la misma transacción, para que
        // vea los `obra_autor` recién insertados de arriba y aplique la misma
        // regla única que el resto del sistema.
        autoresTexto: await autoresDeObra(nuevaObra.id, tx),
        fuenteMetadatos: `${libro.fuente}+revision`
      }).returning();

      await tx.insert(ejemplar).values({
        edicionId: nuevaEdicion.id,
        propietarioId,
        tipo: 'fisico',
        notaEjemplar: `ISBN ${caso.isbn ?? '?'} omitido: estaba asignado a otro libro.`
      });
    }

    await tx.update(revisionDuplicado).set({ resuelto: true }).where(eq(revisionDuplicado.id, id));
  });
}
