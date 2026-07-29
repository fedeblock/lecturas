import {
  pgTable, serial, text, integer, boolean, timestamp, primaryKey, index, uniqueIndex
} from 'drizzle-orm/pg-core';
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

export type Lista = typeof lista.$inferSelect;
export type EtiquetaLista = typeof etiquetaLista.$inferSelect;
