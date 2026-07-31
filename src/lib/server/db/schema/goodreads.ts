import {
  pgEnum, pgTable, integer, real, text, timestamp, jsonb
} from 'drizzle-orm/pg-core';
import { edicion, obra } from './catalogo';

/** Cómo se emparejó la obra con Goodreads. Ordenadas de más fiable a menos. */
export const viaGoodreads = pgEnum('via_goodreads', [
  'calibre', 'isbn', 'asin', 'titulo-autor'
]);

export const estadoGoodreads = pgEnum('estado_goodreads', [
  'ok', 'sin-coincidencia', 'error'
]);

/**
 * Datos de recepción de Goodreads, cacheados. Una fila por OBRA, no por
 * edición: la valoración y los géneros son de nivel «work» en Goodreads, que
 * es lo que aquí se llama obra. Cachear por edición mostraría tres
 * valoraciones distintas del mismo libro en una obra con tres ediciones.
 *
 * Nada de esta tabla se copia jamás a `edicion`. Es dato de un tercero que se
 * muestra atribuido, y `edicion.busqueda` es una columna GENERATED sobre
 * `sinopsis`: escribir ahí movería el índice de búsqueda al navegar.
 */
export const goodreadsObra = pgTable('goodreads_obra', {
  obraId: integer('obra_id').primaryKey().references(() => obra.id, { onDelete: 'cascade' }),
  // Qué edición se emparejó. `set null` y no cascade: si esa edición
  // desaparece, la recepción de la obra sigue siendo válida y se revalidará
  // en el próximo refresco.
  edicionId: integer('edicion_id').references(() => edicion.id, { onDelete: 'set null' }),
  legacyId: text('legacy_id'),
  workId: text('work_id'),
  via: viaGoodreads('via'),
  estado: estadoGoodreads('estado').notNull(),

  /**
   * null significa «no hay valoraciones», no cero estrellas. Pasa de verdad:
   * «Cuentos» de Wang Meng existe en Goodreads con avgRating 0.0 y cero
   * valoraciones, y mostrar «0 estrellas» sería mentir.
   */
  valoracion: real('valoracion'),
  valoraciones: integer('valoraciones').notNull().default(0),
  resenas: integer('resenas').notNull().default(0),
  descripcion: text('descripcion'),
  /** Crudos, sin curar. Mismo patrón que `ejemplar.formatos`. */
  generos: jsonb('generos').$type<string[]>(),
  /**
   * Cuántas valoraciones de cada estrella, de 1 a 5. Cinco enteros o nada.
   *
   * `jsonb` y no cinco columnas: es un vector, siempre se lee entero y nunca se
   * consulta por una estrella suelta. Mismo criterio que `generos`.
   *
   * Es dato de Goodreads sobre SU población de lectores, no sobre esta casa:
   * las valoraciones de la familia viven en `lectura.valoracion` y no se mezclan.
   */
  distribucion: jsonb('distribucion').$type<number[]>(),
  serieTitulo: text('serie_titulo'),
  seriePosicion: text('serie_posicion'),
  /** Solo para mostrar. Nunca completa `edicion.paginas`. */
  paginas: integer('paginas'),

  consultado: timestamp('consultado', { withTimezone: true }).notNull().defaultNow(),
  intentos: integer('intentos').notNull().default(0),
  proximoIntento: timestamp('proximo_intento', { withTimezone: true }).notNull().defaultNow(),
  ultimoError: text('ultimo_error')
});

export type GoodreadsObra = typeof goodreadsObra.$inferSelect;
