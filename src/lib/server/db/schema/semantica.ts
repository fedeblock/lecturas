import { customType, index, integer, pgEnum, pgTable, serial, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';
import { edicion } from './catalogo';
import { usuario } from './auth';

const vector1024 = customType<{ data: number[]; driverData: string }>({
  dataType: () => 'vector(1024)',
  toDriver: (vector) => `[${vector.join(',')}]`,
  fromDriver: (valor) => String(valor).slice(1, -1).split(',').map(Number)
});

export const tipoDocumentoSemantico = pgEnum('tipo_documento_semantico', ['catalogo', 'nota']);

export const tipoFragmentoSemantico = pgEnum('tipo_fragmento_semantico', [
  'identidad', 'temas', 'editorial', 'sinopsis'
]);

export const documentoSemantico = pgTable('documento_semantico', {
  id: serial('id').primaryKey(),
  edicionId: integer('edicion_id').notNull().references(() => edicion.id, { onDelete: 'cascade' }),
  /** null en catálogo; el id propio en notas, que jamás se comparte. */
  usuarioId: integer('usuario_id').references(() => usuario.id, { onDelete: 'cascade' }),
  tipo: tipoDocumentoSemantico('tipo').notNull(),
  origenId: integer('origen_id'),
  texto: text('texto').notNull(),
  huella: text('huella').notNull(),
  modelo: text('modelo').notNull(),
  embedding: vector1024('embedding').notNull(),
  actualizado: timestamp('actualizado', { withTimezone: true }).notNull().defaultNow()
}, (t) => [
  uniqueIndex('documento_semantico_origen_uq').on(t.tipo, t.origenId),
  index('documento_semantico_edicion_idx').on(t.edicionId),
  index('documento_semantico_usuario_idx').on(t.usuarioId)
]);

export const fragmentoSemantico = pgTable('fragmento_semantico', {
  id: serial('id').primaryKey(),
  edicionId: integer('edicion_id').notNull()
    .references(() => edicion.id, { onDelete: 'cascade' }),
  tipo: tipoFragmentoSemantico('tipo').notNull(),
  indice: integer('indice').notNull().default(0),
  idioma: text('idioma').notNull().default('und'),
  texto: text('texto').notNull(),
  huella: text('huella').notNull(),
  espacio: text('espacio').notNull(),
  modeloGeneracion: text('modelo_generacion').notNull(),
  embedding: vector1024('embedding').notNull(),
  actualizado: timestamp('actualizado', { withTimezone: true })
    .notNull().defaultNow()
}, (t) => [
  uniqueIndex('fragmento_semantico_identidad_uq')
    .on(t.edicionId, t.tipo, t.indice, t.idioma, t.espacio),
  index('fragmento_semantico_edicion_idx').on(t.edicionId)
]);

export const trabajoIndexacionSemantica = pgTable('trabajo_indexacion_semantica', {
  edicionId: integer('edicion_id').primaryKey()
    .references(() => edicion.id, { onDelete: 'cascade' }),
  version: integer('version').notNull().default(1),
  intentos: integer('intentos').notNull().default(0),
  proximoIntento: timestamp('proximo_intento', { withTimezone: true }).notNull().defaultNow(),
  reservadoHasta: timestamp('reservado_hasta', { withTimezone: true }),
  tokenReclamacion: text('token_reclamacion'),
  ultimoError: text('ultimo_error'),
  creado: timestamp('creado', { withTimezone: true }).notNull().defaultNow(),
  actualizado: timestamp('actualizado', { withTimezone: true }).notNull().defaultNow()
}, (t) => [
  index('trabajo_indexacion_semantica_pendiente_idx')
    .on(t.proximoIntento, t.reservadoHasta)
]);
