import { eq, sql } from 'drizzle-orm';
import { db } from '../db';
import { hogar, usuario } from '../db/schema';
import { hashearPassword } from '../auth/password';

/**
 * Alta y administración de cuentas.
 *
 * ⚠️ NINGUNA función de este módulo comprueba quién la llama. Toda ruta que
 * las invoque tiene que poner su propia guarda de admin, y **dentro de la
 * acción**: en un POST el `load` de la página no corre. Mismo criterio que
 * `calibre/sync.ts`.
 *
 * ## Si entra LDAP
 *
 * La contraseña está aislada a propósito en un único punto —`crearUsuario`,
 * las tres líneas marcadas abajo—. Todo lo demás de este módulo (rol, hogar,
 * activo, estadísticas) es información local de la aplicación que LDAP no
 * provee y que sobrevive intacta a la migración.
 *
 * Lo que habría que tocar el día que entre:
 *
 *   1. `usuario.hash_password` es NOT NULL. Un usuario autenticado contra
 *      LDAP no tiene contraseña local: hay que hacerla anulable.
 *   2. `crearUsuario` deja de recibir `password` y pasa a autorizar una
 *      identidad de LDAP asignándole rol y hogar.
 *   3. `/entrar/+page.server.ts` cambia `verificarPassword` por el bind
 *      contra el directorio.
 *
 * Lo que NO hay que tocar: `crearSesion`, `validarSesion` e
 * `invalidarSesion`. Las sesiones viven en Postgres y son independientes de
 * cómo se probó la identidad.
 */

/** Mínimo de caracteres de una contraseña local. */
export const MINIMO_PASSWORD = 8;

/** Un fallo de alta que la interfaz puede mostrar tal cual a una persona. */
export class ErrorAltaUsuario extends Error {}

export type NuevoUsuario = {
  nombre: string;
  email: string;
  rol: 'admin' | 'miembro';
  hogarId: number;
  /** Contraseña local. Es lo único de este módulo que LDAP se lleva por delante. */
  password: string;
};

export async function crearUsuario(datos: NuevoUsuario) {
  const nombre = datos.nombre.trim();
  // Minúsculas y sin espacios porque /entrar busca así. Guardarlo tal cual
  // haría que un alta con mayúsculas no pudiera entrar nunca, y el mensaje de
  // login ("email o contraseña incorrectos") no daría ninguna pista.
  const email = datos.email.trim().toLowerCase();

  if (!nombre) throw new ErrorAltaUsuario('Poné un nombre.');
  if (!email.includes('@')) throw new ErrorAltaUsuario('Ese email no parece válido.');
  if (datos.password.length < MINIMO_PASSWORD) {
    throw new ErrorAltaUsuario(`La contraseña necesita al menos ${MINIMO_PASSWORD} caracteres.`);
  }

  const [casa] = await db.select({ id: hogar.id }).from(hogar)
    .where(eq(hogar.id, datos.hogarId)).limit(1);
  if (!casa) throw new ErrorAltaUsuario('Ese hogar no existe.');

  const [ya] = await db.select({ id: usuario.id }).from(usuario)
    .where(eq(usuario.email, email)).limit(1);
  if (ya) throw new ErrorAltaUsuario('Ya hay una cuenta con ese email.');

  const [creado] = await db.insert(usuario).values({
    nombre,
    email,
    hashPassword: await hashearPassword(datos.password), // <- el punto LDAP
    rol: datos.rol,
    hogarId: datos.hogarId
  }).returning({
    id: usuario.id, nombre: usuario.nombre, email: usuario.email,
    rol: usuario.rol, activo: usuario.activo
  });

  return creado;
}

/**
 * Activa o desactiva una cuenta.
 *
 * No hay borrado: un usuario borrado se llevaría por delante sus lecturas y
 * notas (`lectura.usuario_id` va en cascada) y dejaría ejemplares sin
 * propietario. Desactivar corta el acceso de inmediato —`validarSesion` exige
 * `activo`, así que las sesiones abiertas dejan de valer en la petición
 * siguiente— y no destruye nada.
 */
export async function cambiarActivo(usuarioId: number, activo: boolean) {
  await db.update(usuario).set({ activo }).where(eq(usuario.id, usuarioId));
}

export type EstadisticasUsuario = {
  id: number;
  nombre: string;
  email: string;
  rol: 'admin' | 'miembro';
  activo: boolean;
  hogarNombre: string;
  creado: Date;
  terminados: number;
  leyendo: number;
  pendientes: number;
  abandonados: number;
  /** Media de las lecturas valoradas. `null` si no valoró ninguna. */
  valoracionMedia: number | null;
  /**
   * Cuántas notas escribió, privadas incluidas. Es un conteo y nunca el
   * texto: saber que alguien escribió 42 notas no revela ninguna. La columna
   * `visibilidad` sigue siendo el único mecanismo de privacidad, y este
   * módulo no la elude — no lee `nota.texto` en ningún momento.
   */
  notas: number;
  ultimaActividad: Date | null;
};

/**
 * Todos los usuarios con su actividad de lectura, en una sola consulta.
 *
 * Los conteos van como subconsultas escalares y no como joins agregados: una
 * lectura tiene N notas, así que un join a las dos multiplicaría las filas y
 * cada lectura se contaría una vez por nota. Con cinco personas en una casa
 * el coste da igual; la corrección, no.
 *
 * **Nunca devuelve `hash_password`.** Las columnas van enumeradas una a una
 * en vez de un `select *` justamente para que añadir una columna al esquema
 * no la publique sin querer.
 */
export async function estadisticasUsuarios(): Promise<EstadisticasUsuario[]> {
  const filas = await db.execute(sql`
    select
      u.id, u.nombre, u.email, u.rol, u.activo, u.creado,
      h.nombre as "hogarNombre",
      (select count(*) from lectura l
        where l.usuario_id = u.id and l.estado = 'terminado')   as terminados,
      (select count(*) from lectura l
        where l.usuario_id = u.id and l.estado = 'leyendo')     as leyendo,
      (select count(*) from lectura l
        where l.usuario_id = u.id and l.estado = 'pendiente')   as pendientes,
      (select count(*) from lectura l
        where l.usuario_id = u.id and l.estado = 'abandonado')  as abandonados,
      -- avg() ya ignora los NULL, así que una lectura sin valorar no arrastra
      -- la media como si fuera un cero.
      (select avg(l.valoracion) from lectura l
        where l.usuario_id = u.id)                              as "valoracionMedia",
      (select count(*) from nota n
         join lectura l on l.id = n.lectura_id
        where l.usuario_id = u.id)                              as notas,
      greatest(
        (select max(l.inicio) from lectura l where l.usuario_id = u.id),
        (select max(l.fin)    from lectura l where l.usuario_id = u.id),
        (select max(n.creada) from nota n
           join lectura l on l.id = n.lectura_id
          where l.usuario_id = u.id)
      )                                                         as "ultimaActividad"
    from usuario u
    join hogar h on h.id = u.hogar_id
    order by u.activo desc, u.nombre asc
  `);

  return filas.map((f) => ({
    id: Number(f.id),
    nombre: String(f.nombre),
    email: String(f.email),
    rol: f.rol as 'admin' | 'miembro',
    activo: f.activo === true,
    hogarNombre: String(f.hogarNombre),
    creado: new Date(f.creado as string),
    terminados: Number(f.terminados),
    leyendo: Number(f.leyendo),
    pendientes: Number(f.pendientes),
    abandonados: Number(f.abandonados),
    valoracionMedia: f.valoracionMedia === null ? null : Number(f.valoracionMedia),
    notas: Number(f.notas),
    ultimaActividad: f.ultimaActividad === null ? null : new Date(f.ultimaActividad as string)
  }));
}

/** Los hogares, para el desplegable del formulario de alta. */
export async function hogaresDisponibles() {
  return db.select({ id: hogar.id, nombre: hogar.nombre }).from(hogar).orderBy(hogar.nombre);
}

/** Una cuenta por su email, ya normalizado como lo guarda `crearUsuario`. */
export async function usuarioPorEmail(email: string) {
  const [u] = await db
    .select({
      id: usuario.id, nombre: usuario.nombre, email: usuario.email,
      rol: usuario.rol, activo: usuario.activo, hogarId: usuario.hogarId
    })
    .from(usuario)
    .where(eq(usuario.email, email.trim().toLowerCase()))
    .limit(1);
  return u ?? null;
}

/**
 * Resuelve el hogar de una cuenta nueva a partir de un id o de un nombre.
 *
 * Tres casos, y la diferencia entre ellos importa:
 *
 *   - **Un número**: tiene que existir. Si no, se aborta — inventar un hogar
 *     porque alguien tipeó mal un id deja la casa partida en dos y no se nota
 *     hasta que media familia no ve los libros de la otra.
 *   - **Un nombre que existe**: se une a ese.
 *   - **Un nombre que no existe**: lo crea.
 *
 * Vive acá y no en el script del CLI porque es una regla del producto, no de
 * la línea de comandos: el día que el alta de usuarios se haga desde `/admin`
 * va a necesitar exactamente esta misma decisión.
 */
export async function asegurarHogar(
  referencia: string
): Promise<{ id: number; nombre: string; recienCreado: boolean }> {
  const texto = referencia.trim();
  if (!texto) throw new ErrorAltaUsuario('Indicá un hogar por id o por nombre.');

  if (/^\d+$/.test(texto)) {
    const id = Number(texto);
    const [casa] = await db.select({ id: hogar.id, nombre: hogar.nombre })
      .from(hogar).where(eq(hogar.id, id)).limit(1);
    if (!casa) {
      const hay = await hogaresDisponibles();
      const lista = hay.length
        ? hay.map((h) => `${h.id} (${h.nombre})`).join(', ')
        : 'ninguno todavía';
      throw new ErrorAltaUsuario(`No existe el hogar ${id}. Hogares: ${lista}.`);
    }
    return { ...casa, recienCreado: false };
  }

  const [ya] = await db.select({ id: hogar.id, nombre: hogar.nombre })
    .from(hogar).where(eq(hogar.nombre, texto)).limit(1);
  if (ya) return { ...ya, recienCreado: false };

  const [nueva] = await db.insert(hogar).values({ nombre: texto })
    .returning({ id: hogar.id, nombre: hogar.nombre });
  return { ...nueva, recienCreado: true };
}
