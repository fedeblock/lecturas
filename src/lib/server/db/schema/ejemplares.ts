import {
  pgTable, serial, text, integer, timestamp, pgEnum, uniqueIndex, index, check, jsonb,
  // Para la autorreferencia de `prestamo.desdePrestamoId`: sin anotar el tipo de
  // retorno, TypeScript tiene que inferir la tabla mientras la está definiendo y
  // se queda en un ciclo.
  type AnyPgColumn
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { usuario, sitio } from './auth';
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
  // no tiene cómo reponer — su sitio físico ("Living, estante 3") y su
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
  sitioId: integer('sitio_id').references(() => sitio.id),
  calibreBookId: integer('calibre_book_id'),
  // Formato y tamaño juntos en una sola columna, no en dos paralelas: dos
  // columnas pueden desincronizarse entre sí, una no. El orden de la lista es
  // significativo — lo fija `ordenarFormatos` al leer Calibre, y es el que
  // ofrece la ficha.
  formatos: jsonb('formatos').$type<FormatoEjemplar[]>(),
  estado: estadoEjemplar('estado').notNull().default('disponible'),
  /*
    Cuándo se dio de baja esta copia, o null si sigue en casa.

    Una MARCA DE TIEMPO y no un tercer valor de `estado_ejemplar`, por dos
    motivos. Primero, porque son cosas ortogonales: `estado` dice si está
    prestado ahora, y esto dice si el libro sigue siendo tuyo — un valor más en
    el enum obligaría a elegir entre las dos y a repasar cada consulta que
    compara contra 'prestado'. Y segundo, porque es el patrón de la casa para
    «esto se terminó»: `prestamo.hasta` y `lectura.fin` son exactamente esto, y
    de paso queda registrado CUÁNDO, que un enum no guarda.

    Se retira en vez de borrar sólo cuando el ejemplar tiene préstamos: ahí un
    DELETE se llevaría por delante quién lo tuvo, que es un hecho de otras
    personas y no sólo del libro. Sin historia, se borra de verdad.
  */
  retiradoEn: timestamp('retirado_en', { withTimezone: true }),
  notaEjemplar: text('nota_ejemplar'),
  loteId: integer('lote_id').references(() => loteImport.id),
  creado: timestamp('creado', { withTimezone: true }).notNull().defaultNow()
}, (t) => [
  check('ejemplar_fisico_ck', sql`${t.tipo} <> 'fisico' or (${t.calibreBookId} is null)`),
  check('ejemplar_digital_ck', sql`${t.tipo} <> 'digital' or (${t.sitioId} is null and ${t.calibreBookId} is not null)`),
  // Un libro que ya no tenés no puede estar prestado ni en un estante. Las dos
  // cosas las hace `darDeBajaEjemplar`, y el motor es la última red: una ruta
  // futura que olvide una de las dos debe fallar acá, no dejar un ejemplar
  // retirado ocupando sitio en «Living, estante 3» o contando como prestado.
  check('ejemplar_retirado_ck', sql`${t.retiradoEn} is null or (${t.estado} <> 'prestado' and ${t.sitioId} is null)`),
  uniqueIndex('ejemplar_calibre_uq').on(t.calibreBookId),
  index('ejemplar_edicion_idx').on(t.edicionId),
  index('ejemplar_sitio_idx').on(t.sitioId),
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
  nota: text('nota'),
  /**
   * De qué préstamo viene este, cuando el libro pasó de una persona a otra SIN
   * volver a casa.
   *
   * Es una clave foránea y no un booleano `esTraspaso`: la cadena se podría
   * deducir de los timestamps —dos préstamos consecutivos del mismo ejemplar
   * donde `hasta` del uno es igual a `desde` del otro— pero esa deducción se
   * rompe con cualquier arreglo de datos a mano que toque las fechas. El enlace
   * sobrevive.
   *
   * `null` es lo normal: un préstamo que empezó con el libro en casa.
   *
   * `ON DELETE SET NULL`, y la alternativa importa. Un eslabón de la cadena se
   * puede borrar —`borrarPrestamo` existe para el error de carga— y hay tres
   * opciones para lo que le pasa al siguiente:
   *
   *   - **RESTRICT** obligaría a borrar la cadena de atrás para adelante:
   *     «me equivoqué al cargar» se vuelve un problema de integridad referencial
   *     que quien usa la app no puede resolver.
   *   - **CASCADE** borraría los préstamos posteriores, que son reales.
   *   - **SET NULL** deja el siguiente préstamo en pie y lo convierte en un
   *     préstamo normal, que es exactamente lo que es: si la etapa anterior nunca
   *     existió, esta no vino de ningún traspaso.
   *
   * La primera versión de esta columna NO llevaba clave foránea —el comentario
   * decía que sí y la migración emitió un `integer` pelado— así que un id podía
   * quedar apuntando a una fila borrada y la ficha seguía diciendo «se lo
   * pasaron». Se arregló en la migración 0021.
   */
  desdePrestamoId: integer('desde_prestamo_id')
    .references((): AnyPgColumn => prestamo.id, { onDelete: 'set null' })
}, (t) => [
  // Índice único parcial: como máximo un préstamo abierto por ejemplar.
  uniqueIndex('prestamo_abierto_uq').on(t.ejemplarId).where(sql`${t.hasta} is null`),
  index('prestamo_ejemplar_idx').on(t.ejemplarId),
  // Un préstamo debe tener al menos un destinatario: usuario conocido o texto libre
  check('prestamo_destinatario_ck', sql`${t.aUsuarioId} is not null or ${t.aTexto} is not null`)
]);

export type Ejemplar = typeof ejemplar.$inferSelect;
export type Prestamo = typeof prestamo.$inferSelect;
