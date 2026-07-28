import {
  pgTable, serial, text, integer, timestamp, pgEnum, uniqueIndex, index, check, jsonb
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { usuario, ubicacion } from './auth';
import { edicion } from './catalogo';
import { loteImport } from './importacion';
import type { FormatoEjemplar } from '../../calibre/leer-metadata';

export const tipoEjemplar = pgEnum('tipo_ejemplar', ['fisico', 'digital']);
export const estadoEjemplar = pgEnum('estado_ejemplar', ['disponible', 'prestado']);

// Un ejemplar es una copia concreta. Aquí vive el "dónde está".
// Las restricciones CHECK están en la base de datos y no en la aplicación
// a propósito: son invariantes del modelo, y una ruta que las olvide debe
// fallar en el motor, no producir datos incoherentes.
export const ejemplar = pgTable('ejemplar', {
  id: serial('id').primaryKey(),
  // `restrict`, no `cascade`, por el mismo motivo que `lectura.edicion_id` y
  // `prestamo.ejemplar_id`: un ejemplar guarda trabajo humano que la edición
  // no tiene cómo reponer — su ubicación física ("Living, estante 3") y su
  // `nota_ejemplar` ("este es el que tiene la dedicatoria"). En cascada,
  // borrar una obra llegaba hasta acá y lo destruía en silencio.
  //
  // Nada en `src/` ni en `scripts/` borra una obra o una edición (verificado
  // por grep), así que esto no rompe ningún camino existente: es una guarda
  // contra un borrado manual o un código futuro. `revertirLote` sigue
  // funcionando porque borra ejemplares, no ediciones.
  edicionId: integer('edicion_id').notNull().references(() => edicion.id, { onDelete: 'restrict' }),
  propietarioId: integer('propietario_id').notNull().references(() => usuario.id),
  tipo: tipoEjemplar('tipo').notNull(),
  ubicacionId: integer('ubicacion_id').references(() => ubicacion.id),
  calibreBookId: integer('calibre_book_id'),
  // Formato y tamaño juntos en una sola columna, no en dos paralelas: dos
  // columnas pueden desincronizarse entre sí, una no. El orden de la lista es
  // significativo — lo fija `ordenarFormatos` al leer Calibre, y es el que
  // ofrece la ficha.
  formatos: jsonb('formatos').$type<FormatoEjemplar[]>(),
  estado: estadoEjemplar('estado').notNull().default('disponible'),
  notaEjemplar: text('nota_ejemplar'),
  loteId: integer('lote_id').references(() => loteImport.id),
  creado: timestamp('creado', { withTimezone: true }).notNull().defaultNow()
}, (t) => [
  check('ejemplar_fisico_ck', sql`${t.tipo} <> 'fisico' or (${t.calibreBookId} is null)`),
  check('ejemplar_digital_ck', sql`${t.tipo} <> 'digital' or (${t.ubicacionId} is null and ${t.calibreBookId} is not null)`),
  uniqueIndex('ejemplar_calibre_uq').on(t.calibreBookId),
  index('ejemplar_edicion_idx').on(t.edicionId),
  index('ejemplar_ubicacion_idx').on(t.ubicacionId),
  index('ejemplar_lote_idx').on(t.loteId)
]);

// El préstamo es un historial que se agrega, nunca se pisa. Cerrar un
// préstamo es escribir "hasta", no borrar la fila.
export const prestamo = pgTable('prestamo', {
  id: serial('id').primaryKey(),
  ejemplarId: integer('ejemplar_id').notNull().references(() => ejemplar.id, { onDelete: 'restrict' }),
  aUsuarioId: integer('a_usuario_id').references(() => usuario.id),
  aTexto: text('a_texto'),
  desde: timestamp('desde', { withTimezone: true }).notNull().defaultNow(),
  hasta: timestamp('hasta', { withTimezone: true }),
  nota: text('nota')
}, (t) => [
  // Índice único parcial: como máximo un préstamo abierto por ejemplar.
  uniqueIndex('prestamo_abierto_uq').on(t.ejemplarId).where(sql`${t.hasta} is null`),
  index('prestamo_ejemplar_idx').on(t.ejemplarId),
  // Un préstamo debe tener al menos un destinatario: usuario conocido o texto libre
  check('prestamo_destinatario_ck', sql`${t.aUsuarioId} is not null or ${t.aTexto} is not null`)
]);

export type Ejemplar = typeof ejemplar.$inferSelect;
export type Prestamo = typeof prestamo.$inferSelect;
