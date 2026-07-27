import { pgTable, serial, text, integer, timestamp, pgEnum, index, check } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { usuario } from './auth';
import { edicion } from './catalogo';

export const estadoLectura = pgEnum('estado_lectura', ['pendiente', 'leyendo', 'terminado', 'abandonado']);
export const visibilidad = pgEnum('visibilidad', ['privada', 'familia']);

// Una lectura es un usuario leyendo una edición. No hay unicidad sobre
// (usuario, edicion) a propósito: releer un libro es una lectura nueva.
export const lectura = pgTable('lectura', {
  id: serial('id').primaryKey(),
  usuarioId: integer('usuario_id').notNull().references(() => usuario.id, { onDelete: 'cascade' }),
  edicionId: integer('edicion_id').notNull().references(() => edicion.id, { onDelete: 'restrict' }),
  estado: estadoLectura('estado').notNull().default('pendiente'),
  inicio: timestamp('inicio', { withTimezone: true }),
  fin: timestamp('fin', { withTimezone: true }),
  progresoPct: integer('progreso_pct').notNull().default(0),
  valoracion: integer('valoracion')
}, (t) => [
  check('lectura_progreso_ck', sql`${t.progresoPct} between 0 and 100`),
  check('lectura_valoracion_ck', sql`${t.valoracion} is null or ${t.valoracion} between 1 and 5`),
  index('lectura_usuario_idx').on(t.usuarioId),
  index('lectura_edicion_idx').on(t.edicionId)
]);

// Las notas cuelgan de la lectura, no del libro: son de quien leyó, y de
// esa vuelta concreta.
export const nota = pgTable('nota', {
  id: serial('id').primaryKey(),
  lecturaId: integer('lectura_id').notNull().references(() => lectura.id, { onDelete: 'cascade' }),
  texto: text('texto').notNull(),
  pagina: integer('pagina'),
  visibilidad: visibilidad('visibilidad').notNull().default('privada'),
  creada: timestamp('creada', { withTimezone: true }).notNull().defaultNow()
}, (t) => [index('nota_lectura_idx').on(t.lecturaId)]);

export type Lectura = typeof lectura.$inferSelect;
export type Nota = typeof nota.$inferSelect;
export type EstadoLectura = (typeof estadoLectura.enumValues)[number];
export type Visibilidad = (typeof visibilidad.enumValues)[number];
