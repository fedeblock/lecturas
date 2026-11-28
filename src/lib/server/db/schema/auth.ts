import {
  pgTable, serial, text, integer, boolean, timestamp, pgEnum, uniqueIndex, index
} from 'drizzle-orm/pg-core';

export const rolUsuario = pgEnum('rol_usuario', ['admin', 'miembro']);

/**
 * Qué paleta ve esta cuenta.
 *
 * `sistema` es el valor por defecto y no es lo mismo que `dia`: deja decidir al
 * ajuste del sistema operativo, así que sigue al teléfono cuando se pone en
 * oscuro de noche. Los otros dos lo fuerzan.
 *
 * Está en la base y no en `localStorage` porque la elección tiene que seguir a la
 * persona de la cama al teléfono, y porque así el servidor puede emitir el tema
 * correcto en el HTML — sin eso habría un destello de la paleta equivocada en
 * cada carga.
 */
export const temaUsuario = pgEnum('tema_usuario', ['sistema', 'dia', 'noche']);

/**
 * En qué idioma ve la interfaz esta cuenta.
 *
 * La columna es NULLABLE y el nulo NO es un hueco: significa «seguí al
 * navegador», que es lo mismo que `sistema` significa para el tema. La forma es
 * distinta —allá un miembro del enum, acá la ausencia— y la razón es mecánica:
 * la cadena de estrategias de Paraglide avanza al siguiente eslabón cuando
 * `getLocale` devuelve `undefined`, así que un nulo cae solo en
 * `preferredLanguage`. Un tercer valor `'navegador'` obligaría a traducirlo a
 * `undefined` en el camino, que es un adaptador para no tener un nulo.
 *
 * Está en la base por el mismo motivo que el tema: la elección sigue a la
 * persona entre dispositivos, y el servidor puede emitir `<html lang>` correcto
 * en la primera respuesta.
 *
 * Nombra el idioma de la INTERFAZ. Los títulos, las sinopsis y las etiquetas del
 * catálogo se muestran siempre en su idioma original, como ya dice `idiomas.ts`.
 */
export const idiomaUsuario = pgEnum('idioma_usuario', ['es', 'en']);

/**
 * Una localización: el sitio del mundo donde hay libros de esta biblioteca.
 *
 * Se llamaba `hogar` y el nombre mentía por lo estrecho: los valores reales son
 * «Casa», pero también «Oficina», «Consulta», «Estudio». Lo que agrupa no es una
 * familia, es un lugar.
 *
 * Sigue haciendo dos cosas, y es a propósito: agrupa PERSONAS
 * (`usuario.localizacionId` decide quién ve qué) y agrupa SITIOS. Una cuenta
 * pertenece a una sola localizacion.
 */
export const localizacion = pgTable('localizacion', {
  id: serial('id').primaryKey(),
  nombre: text('nombre').notNull()
});

export const usuario = pgTable('usuario', {
  id: serial('id').primaryKey(),
  nombre: text('nombre').notNull(),
  email: text('email').notNull(),
  /** Último destinatario de un ebook enviado con éxito, independiente del login. */
  emailEbooks: text('email_ebooks'),
  hashPassword: text('hash_password').notNull(),
  rol: rolUsuario('rol').notNull().default('miembro'),
  localizacionId: integer('localizacion_id').notNull().references(() => localizacion.id),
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
  tema: temaUsuario('tema').notNull().default('sistema'),
  /** Nulo = seguí al navegador. Ver `idiomaUsuario`, arriba. */
  idioma: idiomaUsuario('idioma'),
  creado: timestamp('creado', { withTimezone: true }).notNull().defaultNow()
}, (t) => [uniqueIndex('usuario_email_uq').on(t.email)]);

export const sesion = pgTable('sesion', {
  id: text('id').primaryKey(),
  usuarioId: integer('usuario_id').notNull().references(() => usuario.id, { onDelete: 'cascade' }),
  expira: timestamp('expira', { withTimezone: true }).notNull()
}, (t) => [index('sesion_usuario_idx').on(t.usuarioId)]);

/** Claves de solo lectura por dispositivo; el secreto nunca se almacena. */
export const opdsCredencial = pgTable('opds_credencial', {
  id: serial('id').primaryKey(),
  usuarioId: integer('usuario_id').notNull().references(() => usuario.id, { onDelete: 'cascade' }),
  nombre: text('nombre').notNull(),
  hashClave: text('hash_clave').notNull(),
  creado: timestamp('creado', { withTimezone: true }).notNull().defaultNow(),
  revocadoEn: timestamp('revocado_en', { withTimezone: true })
}, (t) => [uniqueIndex('opds_credencial_hash_uq').on(t.hashClave), index('opds_credencial_usuario_idx').on(t.usuarioId)]);

// Un sitio es un lugar concreto dentro de una localización: "Living, estante 3",
// "Armario del despacho". Solo los ejemplares físicos apuntan aquí.
export const sitio = pgTable('sitio', {
  id: serial('id').primaryKey(),
  localizacionId: integer('localizacion_id').notNull().references(() => localizacion.id),
  nombre: text('nombre').notNull(),
  orden: integer('orden').notNull().default(0)
}, (t) => [index('sitio_localizacion_idx').on(t.localizacionId)]);

export type Sitio = typeof sitio.$inferSelect;

/**
 * El enlace para elegir contraseña que se envía por correo. La cuenta es la
 * clave primaria: hay a lo sumo UNO vivo, y pedir otro pisa al anterior. Como
 * en `sesion` y `opds_credencial`, el token no se guarda, solo su huella.
 */
export const enlaceAcceso = pgTable('enlace_acceso', {
  usuarioId: integer('usuario_id').primaryKey().references(() => usuario.id, { onDelete: 'cascade' }),
  hashToken: text('hash_token').notNull(),
  expira: timestamp('expira', { withTimezone: true }).notNull(),
  creado: timestamp('creado', { withTimezone: true }).notNull().defaultNow()
}, (t) => [uniqueIndex('enlace_acceso_hash_uq').on(t.hashToken)]);
