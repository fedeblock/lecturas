import {
  pgTable, serial, text, integer, boolean, timestamp, primaryKey, index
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

export type Lista = typeof lista.$inferSelect;
