import type { Evento, TipoEvento } from '../../actividad-tipos';

export type Cursor = { fecha: Date; tipo: TipoEvento; refId: string };

/**
 * El separador de los tres campos del cursor.
 *
 * El byte nulo, y no ':' ni '|': el `refId` de un `lista_item` ES '12:340', y un
 * separador que puede aparecer DENTRO de un campo parte mal la cadena y manda la
 * página siguiente a otro sitio. Un byte nulo no aparece en un ISO 8601, ni en un
 * nombre de tipo, ni en un id.
 */
const SEP = '\u0000';

/**
 * La forma EXACTA que produce `Date.prototype.toISOString()` para un año normal.
 *
 * No alcanza con que `new Date(iso)` no sea NaN, que era la única comprobación
 * que había: JavaScript acepta años extendidos —`new Date('+010000-01-01T…')` es
 * válida y `toISOString()` la devuelve con el `+` delante— y esa cadena viaja
 * entera hasta el `::timestamptz` de `index.ts`, donde Postgres la rechaza con
 * `time zone displacement out of range`. El resultado era un 500 en
 * `/perfil/N?cursor=…`, que es exactamente lo que el comentario de abajo promete
 * que no puede pasar.
 */
const ISO_EXACTO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

export function codificarCursor(e: Evento): string {
  return Buffer.from(
    [e.fecha.toISOString(), e.tipo, e.refId].join(SEP), 'utf8'
  ).toString('base64url');
}

/**
 * Descifra el cursor, o devuelve `null` si no cuadra.
 *
 * **Nunca lanza.** El cursor viaja en la URL, así que es entrada del cliente: uno
 * corrupto en un enlace pegado tiene que servir la primera página, no un 500. Es
 * el mismo criterio que `idPositivo` en las rutas —descartar y seguir— y no el de
 * `puntuar`, que sí lanza porque ahí el dato malo viene de un formulario propio y
 * la persona necesita enterarse.
 */
export function descifrarCursor(crudo: string | null | undefined): Cursor | null {
  if (!crudo) return null;
  try {
    const partes = Buffer.from(crudo, 'base64url').toString('utf8').split(SEP);
    if (partes.length !== 3) return null;
    const [iso, tipo, refId] = partes;
    if (!iso || !ISO_EXACTO.test(iso) || !tipo || !refId) return null;
    const fecha = new Date(iso);
    if (Number.isNaN(fecha.getTime())) return null;
    return { fecha, tipo: tipo as TipoEvento, refId };
  } catch {
    return null;
  }
}
