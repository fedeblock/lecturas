import { customType, index, integer, pgEnum, pgTable, serial, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';
import { edicion } from './catalogo';
import { usuario } from './auth';

const vector1024 = customType<{ data: number[]; driverData: string }>({
  dataType: () => 'vector(1024)',
  toDriver: (vector) => `[${vector.join(',')}]`,
  fromDriver: (valor) => String(valor).slice(1, -1).split(',').map(Number)
});


export const tipoFragmentoSemantico = pgEnum('tipo_fragmento_semantico', [
  'identidad', 'temas', 'editorial', 'sinopsis'
]);

/*
  Acá vivía `documentoSemantico`, el almacén heredado de la búsqueda semántica.

  Lo reemplazó `fragmentoSemantico`, que es el que escriben el indexador y
  `buscarSemantica`. La tabla vieja quedó en pie sin que nada la escribiera ni la
  leyera —0 filas en las tres bases, 0 referencias fuera de este fichero— y se
  quitó con la migración `0034`. Queda esta nota y no un `pgTable` comentado: si
  algún día hace falta un almacén por documento, se diseña con la forma que pida
  ese momento.
*/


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
