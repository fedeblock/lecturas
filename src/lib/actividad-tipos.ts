/**
 * Un hecho de la casa, con fecha.
 *
 * NO hay tabla `actividad`, y es la decisión de fondo del spec: los trece
 * eventos se DERIVAN de las tablas de dominio, que ya guardan la fecha de cada
 * hecho. Dos comentarios del esquema lo habían decidido antes de escribirse este
 * módulo —`lectura.creada` («Existen para el muro de actividad por usuario, que
 * todavía no está construido») y `listaItem.agregado`—.
 *
 * Lo que compra: el muro no puede desincronizarse de la base, porque ES la base.
 * Lo que cuesta: un borrado de verdad no deja nada que derivar, así que no se
 * puede contar. Aceptado a sabiendas.
 *
 * Este fichero vive en `src/lib/` y NO en `src/lib/server/actividad/`, que es
 * donde parecería corresponderle. SvelteKit prohíbe que el código de cliente
 * importe nada de `$lib/server` —es la guarda que impide filtrar código de
 * servidor al navegador— y `Actividad.svelte` necesita el tipo `Evento`. Un
 * fichero de tipos puros no tiene nada que esconder, así que vive donde los dos
 * lados lo alcanzan.
 */
export type TipoEvento =
  | 'alta' | 'baja'
  | 'pendiente' | 'empezo' | 'termino' | 'abandono'
  | 'resena' | 'nota'
  | 'lista' | 'lista_item'
  | 'presto' | 'devolvio'
  | 'recomendo';

export type Evento = {
  fecha: Date;
  tipo: TipoEvento;
  actorId: number;
  actorNombre: string;
  actorAvatar: string | null;
  /** La obra del evento, o null en los que no tienen una (una lista, una ráfaga). */
  obraId: number | null;
  edicionId: number | null;
  /** El título, ya resuelto por la consulta. Null cuando `obraId` lo es. */
  titulo: string | null;
  /**
   * La referencia de la fila de origen, como TEXTO.
   *
   * Texto y no entero porque `lista_item` tiene clave compuesta y ningún `id`:
   * su referencia es `'12:340'`. Solo se usa para desempatar el orden y para
   * enlazar, así que que `'10'` ordene antes que `'9'` da igual — hace falta que
   * sea determinista y único dentro de (fecha, tipo), no que sea numérico.
   */
  refId: string;
  /**
   * Lo que solo ese tipo necesita: el puntaje de una reseña, el destinatario de
   * un préstamo, cuántos libros trae una ráfaga.
   *
   * Un `jsonb` y no ocho columnas nulas: siete de cada ocho estarían vacías en
   * cada renglón, y agregar un evento nuevo no debería ensanchar la fila que ven
   * los otros doce.
   */
  extra: Record<string, unknown>;
};
