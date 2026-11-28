import { eq, sql } from 'drizzle-orm';
import { m } from '$lib/paraglide/messages.js';
import { db } from '../db';
import { localizacion, usuario } from '../db/schema';
import { hashearPassword } from '../auth/password';
import { anularEnlace } from '../auth/enlaces';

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
 * las tres líneas marcadas abajo—. Todo lo demás de este módulo (rol, localizacion,
 * activo, estadísticas) es información local de la aplicación que LDAP no
 * provee y que sobrevive intacta a la migración.
 *
 * Lo que habría que tocar el día que entre:
 *
 *   1. `usuario.hash_password` es NOT NULL. Un usuario autenticado contra
 *      LDAP no tiene contraseña local: hay que hacerla anulable.
 *   2. `crearUsuario` deja de recibir `password` y pasa a autorizar una
 *      identidad de LDAP asignándole rol y localizacion.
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
  localizacionId: number;
  /** Contraseña local. Es lo único de este módulo que LDAP se lleva por delante. */
  password: string;
};

export async function crearUsuario(datos: NuevoUsuario) {
  const nombre = datos.nombre.trim();
  // Minúsculas y sin espacios porque /entrar busca así. Guardarlo tal cual
  // haría que un alta con mayúsculas no pudiera entrar nunca, y el mensaje de
  // login ("email o contraseña incorrectos") no daría ninguna pista.
  const email = datos.email.trim().toLowerCase();

  if (!nombre) throw new ErrorAltaUsuario(m.dom_pone_nombre());
  if (!email.includes('@')) throw new ErrorAltaUsuario(m.dom_email_invalido());
  if (datos.password.length < MINIMO_PASSWORD) {
    throw new ErrorAltaUsuario(m.dom_password_minimo({ minimo: MINIMO_PASSWORD }));
  }

  const [casa] = await db.select({ id: localizacion.id }).from(localizacion)
    .where(eq(localizacion.id, datos.localizacionId)).limit(1);
  if (!casa) throw new ErrorAltaUsuario(m.dom_localizacion_no_existe());

  const [ya] = await db.select({ id: usuario.id }).from(usuario)
    .where(eq(usuario.email, email)).limit(1);
  if (ya) throw new ErrorAltaUsuario(m.dom_email_repetido());

  const [creado] = await db.insert(usuario).values({
    nombre,
    email,
    hashPassword: await hashearPassword(datos.password), // <- el punto LDAP
    rol: datos.rol,
    localizacionId: datos.localizacionId
  }).returning({
    id: usuario.id, nombre: usuario.nombre, email: usuario.email,
    rol: usuario.rol, activo: usuario.activo
  });

  return creado;
}

/**
 * LA INVARIANTE: siempre tiene que quedar al menos un admin activo.
 *
 * Se comprueba acá y no en las acciones de la ruta porque **tres operaciones
 * distintas llegan al mismo estado roto**, y puestas en la ruta se implementa
 * una, se copia la segunda y se olvida la tercera:
 *
 *   1. Bajarse uno mismo a `miembro`.
 *   2. Desactivarse uno mismo.
 *   3. Bajar o desactivar al OTRO admin cuando quedan dos —que no se siente
 *      peligroso, y deja la casa con un solo admin que puede ser el que se
 *      desactive después.
 *
 * Sin esto, la única salida de una localización sin admins es el CLI del servidor por
 * ssh, o un UPDATE a mano en Postgres. En una app familiar eso es un
 * ladrillo.
 *
 * `activo` entra en la cuenta a propósito: un admin desactivado no puede
 * entrar, así que para esta invariante no existe.
 */
async function adminsActivosSin(usuarioId: number): Promise<number> {
  const filas = await db.execute(sql`
    select count(*) as n from usuario
    where rol = 'admin' and activo = true and id <> ${usuarioId}
  `);
  return Number(filas[0]?.n ?? 0);
}

/**
 * Se lanza si la operación QUITARÍA el último admin activo.
 *
 * Hacen falta los dos estados, antes y después, y no solo el de después: si la
 * cuenta no era un admin activo, el cambio no puede reducir la cuenta de admins
 * y la invariante no tiene nada que decir.
 *
 * Mirar solo el después estaba mal y lo atraparon dos pruebas que ya existían:
 * desactivar a un MIEMBRO en una instalación sin ningún admin —el caso de una
 * base recién sembrada— daba «es la única cuenta de administración», que además
 * de bloquear algo legítimo era falso.
 */
async function exigirUnAdmin(usuarioId: number, era: boolean, sera: boolean) {
  if (!era || sera) return;
  if (await adminsActivosSin(usuarioId)) return;
  throw new ErrorAltaUsuario(
    m.dom_unico_admin()
  );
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
  const [u] = await db.select({ rol: usuario.rol, activo: usuario.activo })
    .from(usuario).where(eq(usuario.id, usuarioId)).limit(1);
  if (!u) throw new ErrorAltaUsuario(m.dom_cuenta_no_existe());

  // Desactivar a un admin lo saca de la cuenta de admins activos. Desactivar a
  // un miembro no toca esa cuenta, así que la invariante no se mete.
  const esAdmin = u.rol === 'admin';
  await exigirUnAdmin(usuarioId, esAdmin && u.activo, esAdmin && activo);

  await db.update(usuario).set({ activo }).where(eq(usuario.id, usuarioId));
  // Si se reactiva, que no vuelva a valer un correo de antes.
  if (!activo) await anularEnlace(usuarioId);
}

/** Cambia el rol, sin dejar la localización sin administración. */
export async function cambiarRol(usuarioId: number, rol: 'admin' | 'miembro') {
  const [u] = await db.select({ rol: usuario.rol, activo: usuario.activo })
    .from(usuario).where(eq(usuario.id, usuarioId)).limit(1);
  if (!u) throw new ErrorAltaUsuario(m.dom_cuenta_no_existe());

  await exigirUnAdmin(
    usuarioId,
    u.rol === 'admin' && u.activo,
    rol === 'admin' && u.activo
  );

  await db.update(usuario).set({ rol }).where(eq(usuario.id, usuarioId));
}

/**
 * Muda una cuenta a otra localización.
 *
 * No es un cambio cosmético: la localización decide qué ejemplares se ven y en qué
 * sitios se pueden guardar, así que mudar a alguien le cambia el catálogo
 * bajo los pies. Por eso no está en el perfil propio.
 */
export async function cambiarLocalizacion(usuarioId: number, localizacionId: number) {
  const [casa] = await db.select({ id: localizacion.id }).from(localizacion)
    .where(eq(localizacion.id, localizacionId)).limit(1);
  if (!casa) throw new ErrorAltaUsuario(m.dom_localizacion_no_existe());
  await db.update(usuario).set({ localizacionId }).where(eq(usuario.id, usuarioId));
}

/**
 * Le pone una contraseña nueva a una cuenta, sin pedir la anterior.
 *
 * Es la salida para «me olvidé la contraseña» en una casa sin servidor de
 * correo: no hay email de recuperación que mandar, así que la recuperación es
 * que un admin ponga una y la diga en voz alta. No invalida las sesiones
 * abiertas de esa cuenta a propósito — quien está usando la app en el sillón no
 * tiene por qué quedar afuera porque otro le restableció la clave.
 */
export async function restablecerPassword(usuarioId: number, password: string) {
  if (password.length < MINIMO_PASSWORD) {
    throw new ErrorAltaUsuario(m.dom_password_minimo({ minimo: MINIMO_PASSWORD }));
  }
  const [u] = await db.select({ id: usuario.id })
    .from(usuario).where(eq(usuario.id, usuarioId)).limit(1);
  if (!u) throw new ErrorAltaUsuario(m.dom_cuenta_no_existe());

  await db.update(usuario)
    .set({ hashPassword: await hashearPassword(password) })
    .where(eq(usuario.id, usuarioId));
  await anularEnlace(usuarioId);
}

/**
 * Cambia el nombre y el email de una cuenta.
 *
 * El email es la identidad con la que se entra, así que se normaliza igual que
 * en el alta —minúsculas y sin espacios, porque `/entrar` busca así— y se
 * comprueba que no lo tenga otro. Sin esa comprobación el índice único aborta la
 * petición con un 500 en vez de decir qué pasó.
 */
export async function editarCuenta(
  usuarioId: number, datos: { nombre: string; email: string }
) {
  const nombre = datos.nombre.trim();
  const email = datos.email.trim().toLowerCase();

  if (!nombre) throw new ErrorAltaUsuario(m.dom_pone_nombre());
  if (!email.includes('@')) throw new ErrorAltaUsuario(m.dom_email_invalido());

  const [otro] = await db.select({ id: usuario.id }).from(usuario)
    .where(eq(usuario.email, email)).limit(1);
  if (otro && otro.id !== usuarioId) {
    throw new ErrorAltaUsuario(m.dom_email_repetido());
  }

  const [antes] = await db.select({ email: usuario.email }).from(usuario)
    .where(eq(usuario.id, usuarioId)).limit(1);
  await db.update(usuario).set({ nombre, email }).where(eq(usuario.id, usuarioId));
  // El enlace salió hacia la dirección vieja, que quizá ya no es suya.
  if (antes && antes.email !== email) await anularEnlace(usuarioId);
}

/** Crea una localización. Es lo que necesita el alta de la primera cuenta de una casa. */
export async function crearLocalizacion(nombre: string) {
  const limpio = nombre.trim();
  if (!limpio) throw new ErrorAltaUsuario(m.dom_localizacion_nombre());

  const [ya] = await db.select({ id: localizacion.id }).from(localizacion)
    .where(eq(localizacion.nombre, limpio)).limit(1);
  if (ya) throw new ErrorAltaUsuario(m.dom_localizacion_repetida());

  const [nuevo] = await db.insert(localizacion).values({ nombre: limpio })
    .returning({ id: localizacion.id, nombre: localizacion.nombre });
  return nuevo;
}

export async function renombrarLocalizacion(localizacionId: number, nombre: string) {
  const limpio = nombre.trim();
  if (!limpio) throw new ErrorAltaUsuario(m.dom_localizacion_nombre());

  const [otro] = await db.select({ id: localizacion.id }).from(localizacion)
    .where(eq(localizacion.nombre, limpio)).limit(1);
  if (otro && otro.id !== localizacionId) {
    throw new ErrorAltaUsuario(m.dom_localizacion_repetida());
  }

  await db.update(localizacion).set({ nombre: limpio }).where(eq(localizacion.id, localizacionId));
}

/**
 * Borra una localización. Solo si no cuelga nada de ella.
 *
 * Las dos guardas no son simetría burocrática, protegen cosas distintas:
 *
 *   - **Con cuentas no se puede.** `usuario.localizacion_id` es NOT NULL, así que
 *     borrar dejaría a esas personas sin localización, y la aplicación no arranca
 *     desde ahí: `/sitios`, «Mover» y el alta de ejemplares leen ese campo. Hay
 *     que mudarlas primero, que es lo que hace «Mudar de localización» en Cuentas.
 *   - **Con sitios tampoco.** No se borran en cascada a propósito: un sitio puede
 *     tener libros dentro, y decidir qué pasa con ellos es justamente lo que pide
 *     `borrarSitio`. Encadenarlo acá movería cuarenta libros sin que nadie lo
 *     haya pedido.
 *
 * El mensaje dice CUÁNTOS hay de cada cosa: «no se puede» sin el número obliga a
 * ir a contarlos a mano.
 */
export async function borrarLocalizacion(localizacionId: number) {
  const filas = await db.execute(sql`
    select
      (select count(*) from usuario u where u.localizacion_id = ${localizacionId}) as cuentas,
      (select count(*) from sitio s where s.localizacion_id = ${localizacionId})   as sitios,
      (select nombre from localizacion where id = ${localizacionId})               as nombre
  `);
  const uso = filas[0];
  if (!uso || uso.nombre === null) throw new ErrorAltaUsuario(m.dom_localizacion_no_existe());

  const cuentas = Number(uso.cuentas);
  const sitios = Number(uso.sitios);

  if (cuentas > 0 || sitios > 0) {
    const partes = [
      cuentas > 0 ? m.admin_n_cuentas({ cantidad: cuentas }) : null,
      sitios > 0 ? m.admin_n_sitios({ cantidad: sitios }) : null
    ].filter(Boolean);
    /*
      Dos mensajes enteros y no una frase compuesta: la que había pegaba el
      remedio —«Mudá las cuentas» o «Borrá los sitios»— detrás de un tronco
      común, y eso obliga a que las dos mitades encajen igual en los dos
      idiomas. Es la misma trampa que tenía el muro de actividad.
    */
    const que = partes.join(m.admin_loc_y());
    const nombre = String(uso.nombre);
    throw new ErrorAltaUsuario(
      cuentas > 0
        ? m.dom_localizacion_con_cuentas({ nombre, que })
        : m.dom_localizacion_con_sitios({ nombre, que })
    );
  }

  await db.delete(localizacion).where(eq(localizacion.id, localizacionId));
}

/** Las localizaciones con cuántas cuentas y cuántos sitios tiene cada una. */
export async function localizacionesConUso() {
  const filas = await db.execute(sql`
    select h.id, h.nombre,
      (select count(*) from usuario u where u.localizacion_id = h.id)   as cuentas,
      (select count(*) from sitio b where b.localizacion_id = h.id) as sitios
    from localizacion h order by h.nombre
  `);
  return filas.map((f) => ({
    id: Number(f.id),
    nombre: String(f.nombre),
    cuentas: Number(f.cuentas),
    sitios: Number(f.sitios)
  }));
}

export type EstadisticasUsuario = {
  id: number;
  nombre: string;
  email: string;
  rol: 'admin' | 'miembro';
  activo: boolean;
  localizacionId: number;
  localizacionNombre: string;
  avatar: string | null;
  bio: string | null;
  creado: Date;
  terminados: number;
  leyendo: number;
  pendientes: number;
  abandonados: number;
  /** Media de sus reseñas. `null` si no reseñó ninguna obra. */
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
      u.id, u.nombre, u.email, u.rol, u.activo, u.creado, u.avatar, u.bio,
      u.localizacion_id as "localizacionId",
      h.nombre as "localizacionNombre",
      (select count(*) from lectura l
        where l.usuario_id = u.id and l.estado = 'terminado')   as terminados,
      (select count(*) from lectura l
        where l.usuario_id = u.id and l.estado = 'leyendo')     as leyendo,
      (select count(*) from lectura l
        where l.usuario_id = u.id and l.estado = 'pendiente')   as pendientes,
      (select count(*) from lectura l
        where l.usuario_id = u.id and l.estado = 'abandonado')  as abandonados,
      -- Sobre resena desde la migración 0031: lectura.valoracion ya no existe.
      -- Es además más honesto: una fila de resena es una opinión deliberada
      -- sobre la obra, y aquella columna se llenaba de a una edición por vez.
      -- (Sin comillas invertidas en este comentario: la consulta entera vive
      --  dentro de una plantilla de JS y una sola la cortaría en dos.)
      (select avg(r.puntaje) from resena r
        where r.usuario_id = u.id)                              as "valoracionMedia",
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
    join localizacion h on h.id = u.localizacion_id
    order by u.activo desc, u.nombre asc
  `);

  return filas.map((f) => ({
    id: Number(f.id),
    nombre: String(f.nombre),
    email: String(f.email),
    rol: f.rol as 'admin' | 'miembro',
    activo: f.activo === true,
    localizacionId: Number(f.localizacionId),
    localizacionNombre: String(f.localizacionNombre),
    avatar: f.avatar === null ? null : String(f.avatar),
    bio: f.bio === null ? null : String(f.bio),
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

/** Las localizaciones, para el desplegable del formulario de alta. */
export async function localizacionesDisponibles() {
  return db.select({ id: localizacion.id, nombre: localizacion.nombre }).from(localizacion).orderBy(localizacion.nombre);
}

/** Una cuenta por su email, ya normalizado como lo guarda `crearUsuario`. */
export async function usuarioPorEmail(email: string) {
  const [u] = await db
    .select({
      id: usuario.id, nombre: usuario.nombre, email: usuario.email,
      rol: usuario.rol, activo: usuario.activo, localizacionId: usuario.localizacionId
    })
    .from(usuario)
    .where(eq(usuario.email, email.trim().toLowerCase()))
    .limit(1);
  return u ?? null;
}

/**
 * Resuelve la localización de una cuenta nueva a partir de un id o de un nombre.
 *
 * Tres casos, y la diferencia entre ellos importa:
 *
 *   - **Un número**: tiene que existir. Si no, se aborta — inventar una localización
 *     porque alguien tipeó mal un id deja la casa partida en dos y no se nota
 *     hasta que media familia no ve los libros de la otra.
 *   - **Un nombre que existe**: se une a ese.
 *   - **Un nombre que no existe**: lo crea.
 *
 * Vive acá y no en el script del CLI porque es una regla del producto, no de
 * la línea de comandos: el día que el alta de usuarios se haga desde `/admin`
 * va a necesitar exactamente esta misma decisión.
 */
export async function asegurarLocalizacion(
  referencia: string
): Promise<{ id: number; nombre: string; recienCreado: boolean }> {
  const texto = referencia.trim();
  if (!texto) throw new ErrorAltaUsuario('Indicá una localización por id o por nombre.');

  if (/^\d+$/.test(texto)) {
    const id = Number(texto);
    const [casa] = await db.select({ id: localizacion.id, nombre: localizacion.nombre })
      .from(localizacion).where(eq(localizacion.id, id)).limit(1);
    if (!casa) {
      const hay = await localizacionesDisponibles();
      const lista = hay.length
        ? hay.map((h) => `${h.id} (${h.nombre})`).join(', ')
        : 'ninguno todavía';
      throw new ErrorAltaUsuario(`No existe la localización ${id}. Localizaciones: ${lista}.`);
    }
    return { ...casa, recienCreado: false };
  }

  const [ya] = await db.select({ id: localizacion.id, nombre: localizacion.nombre })
    .from(localizacion).where(eq(localizacion.nombre, texto)).limit(1);
  if (ya) return { ...ya, recienCreado: false };

  const [nueva] = await db.insert(localizacion).values({ nombre: texto })
    .returning({ id: localizacion.id, nombre: localizacion.nombre });
  return { ...nueva, recienCreado: true };
}
