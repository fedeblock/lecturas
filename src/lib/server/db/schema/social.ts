import {
  pgTable, serial, text, integer, boolean, timestamp, primaryKey, index, uniqueIndex, check
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { usuario } from './auth';
import { obra } from './catalogo';
import { visibilidad } from './lecturas';

// "Compartir" una lista es pasarle el enlace interno a alguien que ya tiene
// cuenta. No hay enlaces públicos a internet, y por tanto no hay ninguna
// superficie sin autenticar.
export const lista = pgTable('lista', {
  id: serial('id').primaryKey(),
  propietarioId: integer('propietario_id').notNull().references(() => usuario.id, { onDelete: 'cascade' }),
  nombre: text('nombre').notNull(),
  descripcion: text('descripcion'),
  visibilidad: visibilidad('visibilidad').notNull().default('privada'),
  colaborativa: boolean('colaborativa').notNull().default(false),
  /**
   * El NOMBRE del fichero de imagen dentro de LISTAS_IMAGENES_PATH, o null.
   *
   * Se guarda el nombre y no la ruta completa a propósito: el directorio
   * cambia entre desarrollo y el servidor, y una ruta absoluta en la base ataría
   * los datos a una máquina concreta.
   */
  imagenRuta: text('imagen_ruta'),
  creada: timestamp('creada', { withTimezone: true }).notNull().defaultNow()
}, (t) => [index('lista_propietario_idx').on(t.propietarioId)]);

// Los ítems apuntan a la obra, no a la edición: a nadie le importa qué
// traducción concreta le recomiendan.
export const listaItem = pgTable('lista_item', {
  listaId: integer('lista_id').notNull().references(() => lista.id, { onDelete: 'cascade' }),
  // `restrict`: un ítem de lista lleva el comentario que escribió una persona
  // y vive en la lista curada de OTRO usuario. En cascada, borrar una obra
  // vaciaba silenciosamente las listas ajenas, comentario incluido. La
  // cascada de `lista_id` de arriba sí es correcta: borrar tu propia lista es
  // querer borrar sus ítems.
  obraId: integer('obra_id').notNull().references(() => obra.id, { onDelete: 'restrict' }),
  agregadoPor: integer('agregado_por').notNull().references(() => usuario.id),
  orden: integer('orden').notNull().default(0),
  comentario: text('comentario')
}, (t) => [primaryKey({ columns: [t.listaId, t.obraId] })]);

/**
 * El vocabulario de etiquetas DE LISTAS.
 *
 * Aparte de `tag`, que es el de Calibre, y a propósito: son dos cosas que se
 * llaman igual y no lo son. Etiquetar una lista como «regalos» no debería
 * aparecer nunca al hojear el catálogo por etiqueta, y al revés, el selector
 * de una lista no debería ofrecer `prose_contemporary` ni «Verificados» (348),
 * que es lo que hay hoy en `tag` sin curar.
 */
export const etiquetaLista = pgTable('etiqueta_lista', {
  id: serial('id').primaryKey(),
  nombre: text('nombre').notNull(),
  // El normalizado decide la identidad: «Regalos» y «regalos» son la misma
  // etiqueta, y la primera grafía que entró es la que se muestra.
  nombreNorm: text('nombre_norm').notNull()
}, (t) => [uniqueIndex('etiqueta_lista_norm_uq').on(t.nombreNorm)]);

export const listaEtiqueta = pgTable('lista_etiqueta', {
  listaId: integer('lista_id').notNull().references(() => lista.id, { onDelete: 'cascade' }),
  etiquetaId: integer('etiqueta_id').notNull()
    .references(() => etiquetaLista.id, { onDelete: 'cascade' })
}, (t) => [primaryKey({ columns: [t.listaId, t.etiquetaId] })]);

/**
 * Alguien le recomienda una OBRA a alguien, con el motivo escrito.
 *
 * Es la tabla que §11 del handout afirmaba que ya existía y no existía, y sin la
 * cual el punto 2 del escritorio de §6 —«¿Qué me recomendaron?»— no se podía
 * construir. Ver `docs/roadmap.md`.
 *
 * RECOMENDAR NO ES COMPARTIR, y la distinción decide el modelo. Compartir es
 * mandarle a alguien el enlace de `/obra/N`, que cualquier cuenta con sesión abre:
 * no necesita ninguna fila. Recomendar deja un hecho guardado —quién, a quién, qué
 * obra, por qué, cuándo— que además es el material de un sistema de recomendación
 * futuro. Por eso el mensaje es NOT NULL: una fila sin motivo no aporta nada que el
 * enlace no diera gratis.
 *
 * A CUALQUIER CUENTA, no solo a la propia localización. Es la diferencia con
 * `prestar`, que sí se limita a los miembros porque un libro físico se le da en la
 * mano a alguien que está ahí. Una recomendación es información: viaja.
 */
export const recomendacion = pgTable('recomendacion', {
  id: serial('id').primaryKey(),
  /**
   * La OBRA y no la edición. Se recomienda un libro, no una tirada: quien lo
   * reciba va a leer la que tenga a mano, y la ficha de obra es la que muestra
   * todas sus ediciones. Es también lo que dibuja el kit (`r.obraId`).
   *
   * `cascade` y no `restrict`, al revés que `ejemplar.edicion_id`. Ahí el
   * `restrict` protege al ejemplar, que guarda trabajo humano insustituible —su
   * sitio físico, su nota—. Acá lo que se protegería es una recomendación que
   * apunta a un libro que ya no está en el catálogo: no tiene referente, no se
   * puede abrir, y dejarla sería dejar una ficha que no lleva a ninguna parte.
   */
  obraId: integer('obra_id').notNull().references(() => obra.id, { onDelete: 'cascade' }),
  deUsuarioId: integer('de_usuario_id').notNull().references(() => usuario.id, { onDelete: 'cascade' }),
  aUsuarioId: integer('a_usuario_id').notNull().references(() => usuario.id, { onDelete: 'cascade' }),
  /** El motivo, obligatorio. El kit lo dibuja entre comillas, como una cita. */
  mensaje: text('mensaje').notNull(),
  creado: timestamp('creado', { withTimezone: true }).notNull().defaultNow(),
  /**
   * Cuándo la marcó como vista quien la recibió, o null si todavía no.
   *
   * Una fecha y no un booleano, por el mismo motivo que `prestamo.hasta`: marcar
   * como vista es escribir cuándo, no borrar la fila. El hecho de que alguien
   * recomendó algo no deja de ser cierto porque ya se leyó el aviso.
   */
  vistaEn: timestamp('vista_en', { withTimezone: true })
}, (t) => [
  /**
   * Índice único PARCIAL: como máximo una recomendación ABIERTA por (quién, a
   * quién, qué obra). Es el mismo patrón que `prestamo_abierto_uq`.
   *
   * Parcial y no total: insistir un año después —«en serio, leelo»— es legítimo y
   * el modelo lo permite. Lo que no tiene sentido es apretar dos veces el botón y
   * que aparezcan dos fichas idénticas en el inicio de la otra persona.
   */
  uniqueIndex('recomendacion_abierta_uq')
    .on(t.deUsuarioId, t.aUsuarioId, t.obraId)
    .where(sql`${t.vistaEn} is null`),
  // El inicio pregunta «qué me recomendaron a MÍ y está sin ver», en cada carga.
  index('recomendacion_para_idx').on(t.aUsuarioId),
  // Recomendarse a uno mismo es un error de programación, no una función.
  check('recomendacion_no_a_si_mismo_ck', sql`${t.deUsuarioId} <> ${t.aUsuarioId}`)
]);

export type Lista = typeof lista.$inferSelect;
export type EtiquetaLista = typeof etiquetaLista.$inferSelect;
export type Recomendacion = typeof recomendacion.$inferSelect;
