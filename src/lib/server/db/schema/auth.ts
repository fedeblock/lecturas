import {
  pgTable, serial, text, integer, boolean, timestamp, pgEnum, uniqueIndex, index
} from 'drizzle-orm/pg-core';

export const rolUsuario = pgEnum('rol_usuario', ['admin', 'miembro']);

export const hogar = pgTable('hogar', {
  id: serial('id').primaryKey(),
  nombre: text('nombre').notNull()
});

export const usuario = pgTable('usuario', {
  id: serial('id').primaryKey(),
  nombre: text('nombre').notNull(),
  email: text('email').notNull(),
  hashPassword: text('hash_password').notNull(),
  rol: rolUsuario('rol').notNull().default('miembro'),
  hogarId: integer('hogar_id').notNull().references(() => hogar.id),
  activo: boolean('activo').notNull().default(true),
  creado: timestamp('creado', { withTimezone: true }).notNull().defaultNow()
}, (t) => [uniqueIndex('usuario_email_uq').on(t.email)]);

export const sesion = pgTable('sesion', {
  id: text('id').primaryKey(),
  usuarioId: integer('usuario_id').notNull().references(() => usuario.id, { onDelete: 'cascade' }),
  expira: timestamp('expira', { withTimezone: true }).notNull()
}, (t) => [index('sesion_usuario_idx').on(t.usuarioId)]);

// Una ubicación es un sitio concreto dentro de un hogar: "Living, estante 3".
// Solo los ejemplares físicos apuntan aquí.
export const ubicacion = pgTable('ubicacion', {
  id: serial('id').primaryKey(),
  hogarId: integer('hogar_id').notNull().references(() => hogar.id),
  nombre: text('nombre').notNull(),
  orden: integer('orden').notNull().default(0)
}, (t) => [index('ubicacion_hogar_idx').on(t.hogarId)]);

export type Ubicacion = typeof ubicacion.$inferSelect;
