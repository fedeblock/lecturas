import { pgTable, serial, text, integer, timestamp, pgEnum, index, check, uniqueIndex } from 'drizzle-orm/pg-core';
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

/**
 * Dónde se quedó alguien leyendo un libro en el navegador.
 *
 * Tabla aparte y NO una columna de `lectura` a propósito. Una `lectura` es un
 * hecho social —sale en la actividad de la familia y en el perfil— y no tiene
 * unicidad sobre (usuario, edición) porque releer es una lectura nueva. Hojear
 * un libro cinco minutos no es ninguna de las dos cosas: no debería crear una
 * lectura ni tener que elegir a cuál de varias pertenece.
 *
 * Por eso también el `cascade` de las dos claves, al revés que en
 * `ejemplar.edicion_id`: allá se protege trabajo humano que nadie puede
 * reponer, acá no hay ninguno. Una posición sin su usuario o sin su edición no
 * significa nada.
 */
export const posicionLectura = pgTable('posicion_lectura', {
  id: serial('id').primaryKey(),
  usuarioId: integer('usuario_id').notNull().references(() => usuario.id, { onDelete: 'cascade' }),
  // Sobre la edición y no sobre el ejemplar: la edición es la clave duradera
  // —es la que usa `lectura`— y los ejemplares los rehace el sync de Calibre.
  edicionId: integer('edicion_id').notNull().references(() => edicion.id, { onDelete: 'cascade' }),
  // Un CFI de EPUB no significa nada dentro del MOBI del mismo libro, así que
  // la posición es por formato y no por edición a secas.
  formato: text('formato').notNull(),
  // Lo que devuelve `getCFI` de foliate-js: un CFI de verdad en EPUB, y uno
  // sintético construido desde el índice de sección en MOBI y FB2. Es opaco
  // para el servidor, que nunca lo interpreta.
  cfi: text('cfi').notNull(),
  // El seguro. Si una versión futura de foliate cambia su indexado de
  // secciones y el CFI sintético deja de resolver, `goTo({ fraction })` sigue
  // llevando al sitio aproximado. Cuesta una columna.
  fraccion: integer('fraccion').notNull().default(0),
  actualizado: timestamp('actualizado', { withTimezone: true }).notNull().defaultNow()
}, (t) => [
  check('posicion_fraccion_ck', sql`${t.fraccion} between 0 and 100`),
  uniqueIndex('posicion_lectura_uq').on(t.usuarioId, t.edicionId, t.formato)
]);

export type Lectura = typeof lectura.$inferSelect;
export type PosicionLectura = typeof posicionLectura.$inferSelect;
export type Nota = typeof nota.$inferSelect;
export type EstadoLectura = (typeof estadoLectura.enumValues)[number];
export type Visibilidad = (typeof visibilidad.enumValues)[number];
