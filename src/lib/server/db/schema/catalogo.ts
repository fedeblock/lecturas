import {
  pgTable, serial, text, integer, boolean, timestamp, primaryKey, uniqueIndex, index, customType
} from 'drizzle-orm/pg-core';
import { sql, type SQL } from 'drizzle-orm';

// Drizzle no trae un tipo tsvector incorporado: lo declaramos a mano para
// que la columna generada abajo tenga el tipo real de Postgres y no un
// `text` que `@@ plainto_tsquery(...)` no podría usar.
const tsvector = customType<{ data: string; driverData: string }>({
  dataType: () => 'tsvector'
});

export const autor = pgTable('autor', {
  id: serial('id').primaryKey(),
  nombre: text('nombre').notNull(),
  nombreNorm: text('nombre_norm').notNull()
}, (t) => [
  uniqueIndex('autor_norm_uq').on(t.nombreNorm),
  index('autor_norm_trgm').using('gin', sql`${t.nombreNorm} gin_trgm_ops`)
]);

export const serie = pgTable('serie', {
  id: serial('id').primaryKey(),
  nombre: text('nombre').notNull(),
  nombreNorm: text('nombre_norm').notNull()
}, (t) => [uniqueIndex('serie_norm_uq').on(t.nombreNorm)]);

// La obra es el libro como creación: es a este nivel que apuntan listas,
// comentarios y recomendaciones, porque a nadie le importa qué edición
// concreta le recomiendan.
export const obra = pgTable('obra', {
  id: serial('id').primaryKey(),
  tituloCanonico: text('titulo_canonico').notNull(),
  tituloNorm: text('titulo_norm').notNull(),
  serieId: integer('serie_id').references(() => serie.id),
  serieNum: text('serie_num')
}, (t) => [
  index('obra_norm_idx').on(t.tituloNorm),
  index('obra_norm_trgm').using('gin', sql`${t.tituloNorm} gin_trgm_ops`)
]);

export const obraAutor = pgTable('obra_autor', {
  obraId: integer('obra_id').notNull().references(() => obra.id, { onDelete: 'cascade' }),
  autorId: integer('autor_id').notNull().references(() => autor.id),
  orden: integer('orden').notNull().default(0)
}, (t) => [primaryKey({ columns: [t.obraId, t.autorId] })]);

// La edición es el libro como objeto publicado. La española y la inglesa
// son filas distintas de la misma obra.
export const edicion = pgTable('edicion', {
  id: serial('id').primaryKey(),
  obraId: integer('obra_id').notNull().references(() => obra.id, { onDelete: 'cascade' }),
  titulo: text('titulo').notNull(),
  tituloNorm: text('titulo_norm').notNull(),
  idioma: text('idioma').notNull().default('spa'),
  isbn13: text('isbn13'),
  isbn10: text('isbn10'),
  /**
   * Identificadores que Calibre ya tenía y que `leer-metadata.ts` ignoraba.
   * Son bibliográficos, de la misma naturaleza que el ISBN, y por eso viven
   * acá y no en la tabla de Goodreads: el emparejamiento los lee de `edicion`
   * y así el módulo `goodreads/` no toca nunca código de Calibre.
   *
   * En una biblioteca grande hay muchos libros con ASIN y sin ISBN, y algunos con el id
   * de Goodreads puesto a mano.
   */
  asin: text('asin'),
  goodreadsId: text('goodreads_id'),
  editorial: text('editorial'),
  anio: integer('anio'),
  paginas: integer('paginas'),
  portadaRuta: text('portada_ruta'),
  // Las portadas importadas desde fuentes abiertas viven en almacenamiento
  // propio. `portadaRuta` sigue siendo una ruta relativa a Calibre y jamás se
  // reutiliza para no convertir una URL externa en acceso al sistema local.
  portadaExternaRuta: text('portada_externa_ruta'),
  sinopsis: text('sinopsis'),
  fuenteMetadatos: text('fuente_metadatos').notNull().default('manual'),
  creado: timestamp('creado', { withTimezone: true }).notNull().defaultNow(),
  actualizado: timestamp('actualizado', { withTimezone: true }).notNull().defaultNow(),
  // Los autores de la obra, aplanados a texto, únicamente para que la columna
  // generada de abajo los pueda indexar. Es un desnormalizado deliberado: los
  // autores de verdad viven en `obra_autor`/`autor`, y un GENERATED ALWAYS AS
  // no puede leer una tabla unida — solo columnas de su propia fila. Sin esta
  // columna, buscar "Cortázar" no devolvía nada, que es la consulta más
  // frecuente contra una biblioteca personal.
  //
  // La escriben los dos únicos caminos que crean ediciones: `crearEdicion` en
  // catalogo/alta.ts y la rama "separar" de admin/revision.ts. Si algún día
  // aparece un tercero, tiene que escribirla también, o ese libro entra al
  // catálogo sin autores buscables.
  autoresTexto: text('autores_texto'),
  // Índice de texto mantenido por Postgres, no por la aplicación: así no hay
  // forma de que una ruta olvide actualizarlo y deje libros invisibles.
  //
  // 'espanol_sin_acentos' es una configuración de búsqueda propia (creada en
  // la migración 0009, copia de 'spanish' con la capa unaccent agregada):
  // la configuración 'spanish' de Postgres no quita acentos, así que
  // "Cien años" solo indexaba 'años', nunca 'anos'.
  //
  // Los nombres de columna van como identificadores literales, no como
  // referencias `${edicion.titulo}`: Drizzle traduciría eso a
  // `"edicion"."titulo"`, y Postgres rechaza referencias con tabla
  // calificada dentro de un GENERATED ALWAYS AS. La contrapartida es que
  // perdemos el enlace en tiempo de compilación con los nombres de columna:
  // si alguna de estas cuatro columnas se renombra, hay que actualizar este
  // texto a mano.
  busqueda: tsvector('busqueda').generatedAlwaysAs(
    (): SQL => sql`to_tsvector('espanol_sin_acentos',
      coalesce("titulo", '') || ' ' ||
      coalesce("autores_texto", '') || ' ' ||
      coalesce("editorial", '') || ' ' ||
      coalesce("sinopsis", ''))`
  )
}, (t) => [
  uniqueIndex('edicion_isbn13_uq').on(t.isbn13),
  index('edicion_obra_idx').on(t.obraId),
  index('edicion_norm_idx').on(t.tituloNorm),
  index('edicion_busqueda_idx').using('gin', t.busqueda)
]);

export const tag = pgTable('tag', {
  id: serial('id').primaryKey(),
  nombre: text('nombre').notNull()
}, (t) => [uniqueIndex('tag_nombre_uq').on(t.nombre)]);

/**
 * Un vínculo lleva el CONJUNTO de orígenes que lo afirman, no un origen único.
 *
 * Esa es la pieza que deja al sync de Calibre reflejar sus borrados sin pisar
 * lo que no es suyo: al reconciliar baja su propia marca y borra la fila solo
 * cuando no queda ninguna. Un tag que pusieron Calibre Y el enriquecimiento
 * sobrevive a que Calibre lo quite.
 *
 * Tres booleanas y no una fila por origen a propósito: así la clave primaria
 * sigue siendo `(edicion_id, tag_id)` y los seis sitios que leen tags no
 * necesitan `distinct`.
 *
 * `de_usuario` todavía no lo escribe nadie —la edición manual de tags no
 * existe—, y está para que nazca protegida el día que se construya.
 */
export const edicionTag = pgTable('edicion_tag', {
  edicionId: integer('edicion_id').notNull().references(() => edicion.id, { onDelete: 'cascade' }),
  tagId: integer('tag_id').notNull().references(() => tag.id, { onDelete: 'cascade' }),
  deCalibre: boolean('de_calibre').notNull().default(false),
  deEnriquecimiento: boolean('de_enriquecimiento').notNull().default(false),
  deUsuario: boolean('de_usuario').notNull().default(false)
}, (t) => [primaryKey({ columns: [t.edicionId, t.tagId] })]);

export type Obra = typeof obra.$inferSelect;
export type Edicion = typeof edicion.$inferSelect;
