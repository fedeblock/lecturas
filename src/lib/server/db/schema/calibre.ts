import { pgTable, integer, text, timestamp } from 'drizzle-orm/pg-core';

/**
 * Una huella por libro de Calibre, para saltarse en la corrida siguiente los
 * que no cambiaron.
 *
 * Guarda la huella y nada más, no una copia de las columnas de Calibre. Los
 * datos ya viven en `edicion` y `ejemplar`; una segunda copia sería un catálogo
 * paralelo que mantener consistente sin nadie que lo consulte. La única
 * pregunta que hace el sync es «¿cambió este libro desde la última vez?», y
 * para eso alcanza un sha256.
 *
 * No tiene clave foránea a `ejemplar` a propósito: un libro puede estar en la
 * cola de revisión, sin ejemplar todavía, y el ejemplar puede sobrevivir a la
 * desaparición del libro en Calibre. Son dos ciclos de vida distintos.
 */
export const calibreEspejo = pgTable('calibre_espejo', {
  calibreBookId: integer('calibre_book_id').primaryKey(),
  huella: text('huella').notNull(),
  visto: timestamp('visto', { withTimezone: true }).notNull().defaultNow()
});
