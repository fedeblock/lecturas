import { pgTable, serial, text, integer, boolean, timestamp, jsonb, index } from 'drizzle-orm/pg-core';
import { usuario } from './auth';

// Un caso que el resolvedor se negó a decidir. Se guarda el libro entrante
// completo para poder darlo de alta tal cual cuando una persona lo resuelva.
export const revisionDuplicado = pgTable('revision_duplicado', {
  id: serial('id').primaryKey(),
  titulo: text('titulo').notNull(),
  autores: text('autores').notNull(),
  isbn: text('isbn'),
  motivo: text('motivo').notNull(),
  candidatos: jsonb('candidatos').notNull().$type<{ edicionId: number; titulo: string }[]>(),
  payload: jsonb('payload').notNull(),
  resuelto: boolean('resuelto').notNull().default(false),
  creado: timestamp('creado', { withTimezone: true }).notNull().defaultNow()
}, (t) => [index('revision_pendiente_idx').on(t.resuelto)]);

export const loteImport = pgTable('lote_import', {
  id: serial('id').primaryKey(),
  usuarioId: integer('usuario_id').notNull().references(() => usuario.id),
  origen: text('origen').notNull(),
  nombreArchivo: text('nombre_archivo').notNull(),
  filas: integer('filas').notNull().default(0),
  creado: timestamp('creado', { withTimezone: true }).notNull().defaultNow(),
  revertido: timestamp('revertido', { withTimezone: true })
});
