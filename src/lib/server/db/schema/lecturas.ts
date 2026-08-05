import { pgTable, serial, text, integer, timestamp, pgEnum, index, check, uniqueIndex } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { usuario } from './auth';
import { edicion } from './catalogo';

export const estadoLectura = pgEnum('estado_lectura', ['pendiente', 'leyendo', 'terminado', 'abandonado']);
export const visibilidad = pgEnum('visibilidad', ['privada', 'familia']);

// Una lectura es un usuario leyendo una edición. No hay unicidad sobre
// (usuario, edicion) a propósito: releer un libro es una lectura nueva.
export const lectura = pgTable('lectura', {
  id: serial('id').primaryKey(),
  usuarioId: integer('usuario_id').notNull().references(() => usuario.id, { onDelete: 'cascade' }),
  edicionId: integer('edicion_id').notNull().references(() => edicion.id, { onDelete: 'restrict' }),
  estado: estadoLectura('estado').notNull().default('pendiente'),
  inicio: timestamp('inicio', { withTimezone: true }),
  fin: timestamp('fin', { withTimezone: true }),
  progresoPct: integer('progreso_pct').notNull().default(0),
  // `valoracion` vivía acá y se fue a `resena` (ver `schema/social.ts`). Era por
  // lectura y por EDICIÓN, así que releer un libro daba dos puntajes y una obra
  // con tres ediciones podía tener tres — y la ficha, que es de obra, no tenía
  // forma de elegir cuál mostrar. La migración `0031` volcó lo que había.

  /**
   * Cuándo se REGISTRÓ esta lectura, y cuándo se tocó por última vez.
   *
   * No son `inicio` y `fin`, y la diferencia es la que hacía falta: esas dos son
   * del LIBRO —cuándo lo empezaste, cuándo lo terminaste— y las dos son `null` en
   * una lectura marcada «Pendiente». Una fila así no tenía NINGUNA fecha, así que
   * «Fede puso Dune en pendientes» no se podía fechar nunca.
   *
   * `actualizada` la mueve `marcarEstado` en cada cambio: es lo que convierte
   * «cambió de estado» en un hecho fechado en vez de una columna que se
   * sobreescribe en silencio. Mismo par y mismo motivo que en `resena`.
   *
   * Existen para el muro de actividad por usuario, que todavía no está
   * construido. Van igual: una fecha que no se escribe cuando el hecho ocurre no
   * se recupera después.
   */
  creada: timestamp('creada', { withTimezone: true }).notNull().defaultNow(),
  actualizada: timestamp('actualizada', { withTimezone: true }).notNull().defaultNow()
}, (t) => [
  check('lectura_progreso_ck', sql`${t.progresoPct} between 0 and 100`),
  index('lectura_usuario_idx').on(t.usuarioId),
  index('lectura_edicion_idx').on(t.edicionId),
  // Una sola lectura ABIERTA por persona y edición. No contradice lo de arriba:
  // las cerradas quedan exentas, así que releer sigue siendo posible. El
  // predicado es el mismo que define `lecturaAbierta`, y convierte su `limit 1`
  // en una garantía del motor en vez de una esperanza — que es lo único que
  // cubre la carrera del doble envío, imposible de atrapar leyendo antes de
  // escribir.
  uniqueIndex('lectura_abierta_uq').on(t.usuarioId, t.edicionId).where(sql`${t.fin} is null`)
]);

// Las notas cuelgan de la lectura, no del libro: son de quien leyó, y de
// esa vuelta concreta.
export const nota = pgTable('nota', {
  id: serial('id').primaryKey(),
  lecturaId: integer('lectura_id').notNull().references(() => lectura.id, { onDelete: 'cascade' }),
  texto: text('texto').notNull(),
  pagina: integer('pagina'),
  visibilidad: visibilidad('visibilidad').notNull().default('privada'),
  creada: timestamp('creada', { withTimezone: true }).notNull().defaultNow()
}, (t) => [index('nota_lectura_idx').on(t.lecturaId)]);

/**
 * Dónde se quedó alguien leyendo un libro en el navegador.
 *
 * Tabla aparte y NO una columna de `lectura` a propósito. Una `lectura` es un
 * hecho social —sale en la actividad de la familia y en el perfil— y no tiene
 * unicidad sobre (usuario, edición) porque releer es una lectura nueva. Hojear
 * un libro cinco minutos no es ninguna de las dos cosas: no debería crear una
 * lectura ni tener que elegir a cuál de varias pertenece.
 *
 * Por eso también el `cascade` de las dos claves, al revés que en
 * `ejemplar.edicion_id`: allá se protege trabajo humano que nadie puede
 * reponer, acá no hay ninguno. Una posición sin su usuario o sin su edición no
 * significa nada.
 */
export const posicionLectura = pgTable('posicion_lectura', {
  id: serial('id').primaryKey(),
  usuarioId: integer('usuario_id').notNull().references(() => usuario.id, { onDelete: 'cascade' }),
  // Sobre la edición y no sobre el ejemplar: la edición es la clave duradera
  // —es la que usa `lectura`— y los ejemplares los rehace el sync de Calibre.
  edicionId: integer('edicion_id').notNull().references(() => edicion.id, { onDelete: 'cascade' }),
  // Un CFI de EPUB no significa nada dentro del MOBI del mismo libro, así que
  // la posición es por formato y no por edición a secas.
  formato: text('formato').notNull(),
  // Lo que devuelve `getCFI` de foliate-js: un CFI de verdad en EPUB, y uno
  // sintético construido desde el índice de sección en MOBI y FB2. Es opaco
  // para el servidor, que nunca lo interpreta.
  cfi: text('cfi').notNull(),
  // El seguro. Si una versión futura de foliate cambia su indexado de
  // secciones y el CFI sintético deja de resolver, `goTo({ fraction })` sigue
  // llevando al sitio aproximado. Cuesta una columna.
  fraccion: integer('fraccion').notNull().default(0),
  actualizado: timestamp('actualizado', { withTimezone: true }).notNull().defaultNow()
}, (t) => [
  check('posicion_fraccion_ck', sql`${t.fraccion} between 0 and 100`),
  uniqueIndex('posicion_lectura_uq').on(t.usuarioId, t.edicionId, t.formato)
]);

export const tipoMarca = pgEnum('tipo_marca', ['marcapagina', 'subrayado', 'nota']);

/**
 * Un punto del libro que alguien quiso guardar.
 *
 * Un marcapáginas, un subrayado y una nota son el MISMO hecho con distinto
 * relleno; lo que cambia es lo que se le cuelga encima. Por eso una tabla con
 * un tipo y no tres tablas que se diferenciarían en qué columnas dejan nulas.
 *
 * No es lo mismo que `posicion_lectura`, y no van juntas: la posición es una
 * sola por libro y la pisa el lector solo, sin que nadie la pida. Una marca es
 * deliberada y hay muchas. Se parecen en tener un CFI y en nada más.
 *
 * Crear una marca NO crea ninguna `lectura` ni mueve `progresoPct`, igual que
 * la posición. Es a propósito distinto de `escribirNota`, que sí abre una
 * lectura: sentarse a anotar un libro desde la ficha es leerlo, pero subrayar
 * una línea mientras se hojea no lo es.
 */
export const marca = pgTable('marca', {
  id: serial('id').primaryKey(),
  usuarioId: integer('usuario_id').notNull().references(() => usuario.id, { onDelete: 'cascade' }),
  edicionId: integer('edicion_id').notNull().references(() => edicion.id, { onDelete: 'cascade' }),
  // Las mismas claves que `posicion_lectura` y por los mismos motivos: la
  // edición es la duradera, y el formato hace falta porque un CFI de EPUB no
  // significa nada dentro del MOBI del mismo libro.
  formato: text('formato').notNull(),
  tipo: tipoMarca('tipo').notNull(),
  cfi: text('cfi').notNull(),
  // Para ordenar la lista por posición en el libro —que es como se lee, no por
  // cuándo se marcó— y para mostrar el porcentaje al costado.
  fraccion: integer('fraccion').notNull().default(0),
  // DOS columnas de texto y no una: una nota tiene las dos cosas a la vez, el
  // párrafo que la motivó y lo que la persona escribió, y el riel muestra las
  // dos. `extracto` es lo que se seleccionó; `texto`, lo que se escribió.
  extracto: text('extracto'),
  texto: text('texto'),
  // De qué capítulo salió. Sale de `tocItem.label`, que ya llega en cada
  // `relocate` del lector y hasta ahora se tiraba. Sin él, una cita copiada no
  // tiene procedencia y la lista del riel es una fila de porcentajes sueltos.
  capitulo: text('capitulo'),
  /*
    El arranque de la página, y SOLO para el marcapáginas.

    No cabe en `extracto` porque `marca_marcapagina_ck` lo prohíbe ahí, y el
    CHECK tiene razón: `extracto` es lo que alguien SELECCIONÓ y un marcapáginas
    no selecciona nada. Esto es otra cosa —lo que se veía en pantalla al
    guardar— y por eso es otra columna. «MARCA · 2%» no es un marcapáginas:
    dentro de un mes nadie recuerda un libro por su fracción.
  */
  extractoPagina: text('extracto_pagina'),
  visibilidad: visibilidad('visibilidad').notNull().default('privada'),
  creada: timestamp('creada', { withTimezone: true }).notNull().defaultNow()
}, (t) => [
  check('marca_fraccion_ck', sql`${t.fraccion} between 0 and 100`),
  // Los invariantes viven en el motor, como el resto del esquema: una ruta que
  // los olvide debe fallar acá, no producir una marca incoherente.
  check('marca_nota_ck', sql`${t.tipo} <> 'nota' or (${t.texto} is not null and length(trim(${t.texto})) > 0)`),
  check('marca_marcapagina_ck', sql`${t.tipo} <> 'marcapagina' or (${t.texto} is null and ${t.extracto} is null)`),
  // Marcar dos veces el mismo sitio del mismo libro es marcarlo una vez.
  uniqueIndex('marca_uq').on(t.usuarioId, t.edicionId, t.formato, t.cfi),
  index('marca_libro_idx').on(t.usuarioId, t.edicionId, t.formato)
]);

export type Lectura = typeof lectura.$inferSelect;
export type PosicionLectura = typeof posicionLectura.$inferSelect;
export type Marca = typeof marca.$inferSelect;
export type TipoMarca = (typeof tipoMarca.enumValues)[number];
export type Nota = typeof nota.$inferSelect;
export type EstadoLectura = (typeof estadoLectura.enumValues)[number];
export type Visibilidad = (typeof visibilidad.enumValues)[number];
