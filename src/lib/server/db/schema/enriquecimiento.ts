import { pgEnum, pgTable, serial, text, integer, timestamp, uniqueIndex, jsonb } from 'drizzle-orm/pg-core';
import { edicion } from './catalogo';
import type { PropuestaBibliografica } from '../../enriquecimiento/tipos';

export const estadoTrabajoEnriquecimiento = pgEnum('estado_trabajo_enriquecimiento', [
  'pendiente', 'completado', 'error'
]);

export const estadoPropuestaEnriquecimiento = pgEnum('estado_propuesta_enriquecimiento', [
  'pendiente', 'aplicada', 'rechazada'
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

/** Datos externos separados de la ficha hasta que una persona los aprueba. */
export const propuestaEnriquecimiento = pgTable('propuesta_enriquecimiento', {
  id: serial('id').primaryKey(),
  edicionId: integer('edicion_id').notNull().references(() => edicion.id, { onDelete: 'cascade' }),
  proveedor: text('proveedor').notNull(),
  claveExterna: text('clave_externa'),
  portadaUrl: text('portada_url'),
  propuesta: jsonb('propuesta').$type<PropuestaBibliografica>().notNull(),
  camposAplicados: jsonb('campos_aplicados').$type<PropuestaBibliografica>().notNull().default({}),
  estado: estadoPropuestaEnriquecimiento('estado').notNull().default('pendiente'),
  creado: timestamp('creado', { withTimezone: true }).notNull().defaultNow(),
  actualizado: timestamp('actualizado', { withTimezone: true }).notNull().defaultNow()
}, (t) => [uniqueIndex('propuesta_enriquecimiento_fuente_uq').on(t.edicionId, t.proveedor, t.claveExterna)]);
