import { pgEnum, pgTable, serial, text, integer, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';

export const estadoTrabajoEnriquecimiento = pgEnum('estado_trabajo_enriquecimiento', [
  'pendiente', 'completado', 'error'
]);

/** ISBNs que entraron sin ficha y deben volver a consultarse sin duplicar trabajo. */
export const trabajoEnriquecimiento = pgTable('trabajo_enriquecimiento', {
  id: serial('id').primaryKey(),
  isbn13: text('isbn13').notNull(),
  estado: estadoTrabajoEnriquecimiento('estado').notNull().default('pendiente'),
  intentos: integer('intentos').notNull().default(0),
  proximoIntento: timestamp('proximo_intento', { withTimezone: true }).notNull().defaultNow(),
  ultimoError: text('ultimo_error'),
  creado: timestamp('creado', { withTimezone: true }).notNull().defaultNow(),
  actualizado: timestamp('actualizado', { withTimezone: true }).notNull().defaultNow()
}, (t) => [uniqueIndex('trabajo_enriquecimiento_isbn13_uq').on(t.isbn13)]);
