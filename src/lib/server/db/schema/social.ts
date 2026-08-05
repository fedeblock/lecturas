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
  /**
   * Cuándo se agregó. Sabía QUIÉN desde el principio y no cuándo, que es la
   * mitad que le falta a un hecho para poder contarse en un muro de actividad.
   *
   * Las filas anteriores a la migración `0032` llevan la fecha de esa migración
   * y no la real: no hay de dónde sacarla. Si en un muro aparecen muchos ítems
   * apilados el mismo día, es esto y no una tarde de mucho ordenar.
   */
  agregado: timestamp('agregado', { withTimezone: true }).notNull().defaultNow(),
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

/**
 * Lo que alguien opina de una obra: un puntaje de 1 a 5 y, si quiere, por qué.
 *
 * NO ES `recomendacion`, que está veinte líneas más arriba y se le parece lo
 * justo para confundir. Aquella es DIRIGIDA —yo se lo recomiendo a Marina, con
 * motivo obligatorio, y a Marina le sale un aviso en el inicio que puede marcar
 * como visto—. Una reseña no tiene destinatario: se deja puesta y la lee quien
 * pase.
 *
 * Por eso las obligaciones están al revés. En `recomendacion` el mensaje es
 * `NOT NULL` porque una recomendación sin motivo no aporta nada que el enlace no
 * diera gratis. Acá lo obligatorio es el PUNTAJE y el texto es opcional: el
 * control es la estrella, y el texto la explica. Puntuar es barato y llena el
 * promedio de la ficha; escribir es caro y no se le exige a nadie.
 *
 * NOMINATIVA, y por eso no hay columna `visibilidad` como en `nota` y en
 * `lista`. No existe la reseña privada: una nota es para uno, una reseña es para
 * los demás por definición.
 *
 * Reemplaza a `lectura.valoracion`, que era por lectura y por EDICIÓN. Convivir
 * con las dos dejaba dos puntajes distintos del mismo libro en la misma
 * pantalla, y la ficha —que enlaza a `/obra/N`— no tenía forma de elegir cuál
 * mostrar cuando la obra tiene tres ediciones o el libro se releyó.
 */
export const resena = pgTable('resena', {
  id: serial('id').primaryKey(),
  usuarioId: integer('usuario_id').notNull().references(() => usuario.id, { onDelete: 'cascade' }),
  /**
   * La OBRA y no la edición, igual que `recomendacion.obra_id`: se puntúa un
   * libro, no una tirada. A nadie le gustó más la traducción de Alianza.
   */
  obraId: integer('obra_id').notNull().references(() => obra.id, { onDelete: 'cascade' }),
  puntaje: integer('puntaje').notNull(),
  /**
   * Opcional, y `null` cuando no se escribió nada — nunca `''`. Un solo valor
   * para «no escribió» le ahorra a la pantalla tener que preguntar por los dos.
   */
  texto: text('texto'),
  creada: timestamp('creada', { withTimezone: true }).notNull().defaultNow(),
  /**
   * Cambiar de opinión reescribe la fila; no se guarda el historial.
   *
   * Es la diferencia con `lectura`, que a propósito NO tiene unicidad sobre
   * (usuario, edición) porque releer un libro es una lectura nueva y son dos
   * hechos distintos. Una reseña no se relee: se corrige.
   */
  actualizada: timestamp('actualizada', { withTimezone: true }).notNull().defaultNow()
}, (t) => [
  check('resena_puntaje_ck', sql`${t.puntaje} between 1 and 5`),
  // Una reseña por persona y obra. Es lo que convierte el guardado en un upsert
  // en vez de un «leé, mirá si ya está, insertá o actualizá» con su carrera.
  uniqueIndex('resena_usuario_obra_uq').on(t.usuarioId, t.obraId),
  // La sección de la obra pide todas las suyas, y el promedio de las fichas
  // agrupa por obra sobre un puñado de ids.
  index('resena_obra_idx').on(t.obraId)
]);

export type Lista = typeof lista.$inferSelect;
export type EtiquetaLista = typeof etiquetaLista.$inferSelect;
export type Recomendacion = typeof recomendacion.$inferSelect;
export type Resena = typeof resena.$inferSelect;
