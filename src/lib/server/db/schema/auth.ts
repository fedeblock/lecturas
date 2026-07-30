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
  /**
   * Nombre del fichero del avatar en el volumen de avatares, o null.
   *
   * Guarda el NOMBRE y no una ruta: la ruta absoluta depende de dónde esté
   * montado el volumen, que no es lo mismo en un Mac que en el contenedor.
   * Mismo criterio que `lista.imagenRuta`.
   *
   * Sin avatar no hay silueta genérica: se compone con las iniciales. El
   * sistema de diseño no tiene iconos, y una silueta gris igual para todos no
   * dice nada — es el mismo razonamiento por el que una edición sin portada cae
   * a `Lomo` en vez de al libro rojo de Calibre.
   */
  avatar: text('avatar'),
  /** Dos líneas sobre quién es, para la capa social. Opcional y en su idioma. */
  bio: text('bio'),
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
