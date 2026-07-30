import { asc, eq } from 'drizzle-orm';
import { db } from '../db';
import { usuario } from '../db/schema';
import type { Usuario } from '../auth/session';

/**
 * Quién más vive en la misma localización, para los desplegables de «¿a quién?».
 *
 * Las columnas van proyectadas de a una y NUNCA la fila completa de `usuario`:
 * esa trae el hash de la contraseña, y todo lo que un `load` devuelve termina
 * serializado en el HTML. Estaba escrito así en línea en la ficha de obra; se
 * extrajo cuando la pantalla de préstamos necesitó lo mismo, para que la regla
 * viva en un solo sitio en vez de repetirse bien dos veces y mal la tercera.
 */
export function miembrosDeLocalizacion(localizacionId: number) {
  return db
    .select({ id: usuario.id, nombre: usuario.nombre })
    .from(usuario)
    .where(eq(usuario.localizacionId, localizacionId))
    .orderBy(asc(usuario.nombre));
}

/** Lo mismo, a partir de quien pide. */
export const miembrosDelHogar = (u: Usuario) => miembrosDeLocalizacion(u.localizacionId);
