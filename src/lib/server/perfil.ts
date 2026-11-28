import { eq, sql } from 'drizzle-orm';
import { m } from '$lib/paraglide/messages.js';
import { db } from './db';
import { usuario } from './db/schema';
import { hashearPassword, verificarPassword } from './auth/password';
import { MINIMO_PASSWORD } from './admin/usuarios';
import { intentosDeCambio } from './auth/intentos';
import { anularEnlace } from './auth/enlaces';

/**
 * Lo que una persona puede cambiar de su propia cuenta.
 *
 * Está aparte de `admin/usuarios.ts` a propósito, y la diferencia no es de
 * ordenación: **acá todas las funciones reciben el id de quien pide y actúan
 * solo sobre esa fila.** No hay una función de este módulo que pueda tocar la
 * cuenta de otro, así que una ruta de perfil no puede convertirse en una
 * escalada de privilegios por descuido.
 *
 * Lo que NO se puede cambiar desde acá, y por qué:
 *
 *   - **El rol.** Sería la escalada de privilegios más directa posible.
 *   - **La localización.** Cambiarse de localizacion es mudarse: se lleva por delante qué
 *     ejemplares se ven y qué sitios existen. Lo decide un admin.
 *   - **`activo`.** Darse de baja a sí mismo deja la cuenta inaccesible sin que
 *     nadie más pueda notarlo.
 *   - **El email.** Es la identidad con la que se entra, tiene índice único y
 *     `crearUsuario` lo normaliza. Cambiarlo es una operación de admin.
 */

/** Los tres valores que admite el tema. `sistema` deja decidir al navegador. */
export const TEMAS = ['sistema', 'dia', 'noche'] as const;
export type Tema = (typeof TEMAS)[number];

/**
 * Los dos idiomas de la interfaz. El nulo —«seguí al navegador»— no está acá:
 * es la ausencia de elección, no una tercera opción del enum. Ver
 * `schema/auth.ts`.
 */
export const IDIOMAS = ['es', 'en'] as const;
export type Idioma = (typeof IDIOMAS)[number];

/** Tope del texto libre de la bio. Dos o tres líneas, no una biografía. */
export const MAXIMO_BIO = 280;

/** Un fallo que la interfaz puede mostrar tal cual a una persona. */
export class ErrorPerfil extends Error {}

export type Perfil = {
  id: number;
  nombre: string;
  email: string;
  rol: 'admin' | 'miembro';
  localizacionNombre: string;
  avatar: string | null;
  bio: string | null;
  tema: Tema;
  /** Nulo = sigue al navegador; no es «sin datos». */
  idioma: Idioma | null;
  creado: Date;
  terminados: number;
  leyendo: number;
  notas: number;
  listas: number;
};

/**
 * El perfil de alguien con sus propias cifras.
 *
 * Nunca devuelve `hash_password`: las columnas van enumeradas una a una, igual
 * que en `estadisticasUsuarios`, para que agregar una al esquema no la publique
 * sin querer.
 */
export async function verPerfil(usuarioId: number): Promise<Perfil | null> {
  const filas = await db.execute(sql`
    select
      u.id, u.nombre, u.email, u.rol, u.avatar, u.bio, u.tema, u.idioma, u.creado,
      h.nombre as "localizacionNombre",
      (select count(*) from lectura l
        where l.usuario_id = u.id and l.estado = 'terminado') as terminados,
      (select count(*) from lectura l
        where l.usuario_id = u.id and l.estado = 'leyendo')   as leyendo,
      (select count(*) from nota n join lectura l on l.id = n.lectura_id
        where l.usuario_id = u.id)                            as notas,
      (select count(*) from lista li where li.propietario_id = u.id) as listas
    from usuario u
    join localizacion h on h.id = u.localizacion_id
    where u.id = ${usuarioId}
    limit 1
  `);

  const f = filas[0];
  if (!f) return null;
  return {
    id: Number(f.id),
    nombre: String(f.nombre),
    email: String(f.email),
    rol: f.rol as 'admin' | 'miembro',
    localizacionNombre: String(f.localizacionNombre),
    avatar: f.avatar === null ? null : String(f.avatar),
    bio: f.bio === null ? null : String(f.bio),
    tema: f.tema as Tema,
    idioma: f.idioma === null ? null : (f.idioma as Idioma),
    creado: new Date(f.creado as string),
    terminados: Number(f.terminados),
    leyendo: Number(f.leyendo),
    notas: Number(f.notas),
    listas: Number(f.listas)
  };
}

/**
 * Lo que se puede enseñar de una cuenta AJENA.
 *
 * Es `verPerfil` menos `email`, `rol`, `tema` y la localización, y existe como
 * función aparte y no como un parámetro de aquella por dos motivos.
 *
 * Uno: `verPerfil` alimenta `/perfil`, que es «mi cuenta», y devuelve el email y
 * el rol porque esa pantalla los muestra. Todo lo que un `load` devuelve termina
 * serializado en el HTML, así que reutilizarla para `/perfil/[id]` publicaría el
 * email de cualquiera a cualquiera. Las columnas van enumeradas de a una, igual
 * que allá y que en `miembrosDeLocalizacion`: lo que no está en el `select` no se
 * puede filtrar por descuido.
 *
 * Dos: el comentario de cabecera de este módulo dice que todas sus funciones
 * reciben el id de quien pide y actúan solo sobre esa fila. Eso vale para las
 * ESCRITURAS, que es lo que impide que esta pantalla escale privilegios. Leer
 * sobre OTRA persona es una operación distinta y merece decirlo en voz alta.
 *
 * `tema` no sale porque es una preferencia de pantalla de quien mira, no un dato
 * de quien es mirado.
 */
export type PerfilPublico = {
  id: number;
  nombre: string;
  avatar: string | null;
  bio: string | null;
  creado: Date;
  terminados: number;
  leyendo: number;
  notas: number;
  listas: number;
};

export async function verPerfilPublico(usuarioId: number): Promise<PerfilPublico | null> {
  const filas = await db.execute(sql`
    select
      u.id, u.nombre, u.avatar, u.bio, u.creado,
      (select count(*) from lectura l
        where l.usuario_id = u.id and l.estado = 'terminado') as terminados,
      (select count(*) from lectura l
        where l.usuario_id = u.id and l.estado = 'leyendo')   as leyendo,
      -- Las cifras cuentan solo lo VISIBLE, al revés que en verPerfil: aquellas
      -- son tuyas y las ves enteras; estas las mira otra persona, y decir «tiene
      -- 40 notas» de las que 38 son privadas es contarle algo que no puede ver.
      (select count(*) from nota n join lectura l on l.id = n.lectura_id
        where l.usuario_id = u.id and n.visibilidad = 'familia') as notas,
      (select count(*) from lista li
        where li.propietario_id = u.id and li.visibilidad = 'familia') as listas
    from usuario u
    where u.id = ${usuarioId}
    limit 1
  `);

  const f = filas[0];
  if (!f) return null;
  return {
    id: Number(f.id),
    nombre: String(f.nombre),
    avatar: f.avatar === null ? null : String(f.avatar),
    bio: f.bio === null ? null : String(f.bio),
    creado: new Date(f.creado as string),
    terminados: Number(f.terminados),
    leyendo: Number(f.leyendo),
    notas: Number(f.notas),
    listas: Number(f.listas)
  };
}

/** Cambia el nombre visible y la bio. */
export async function actualizarPerfil(
  usuarioId: number, datos: { nombre: string; bio: string }
) {
  const nombre = datos.nombre.trim();
  if (!nombre) throw new ErrorPerfil(m.dom_perfil_nombre());
  if (nombre.length > 80) throw new ErrorPerfil(m.dom_perfil_nombre_largo());

  const bio = datos.bio.trim();
  if (bio.length > MAXIMO_BIO) {
    throw new ErrorPerfil(m.dom_bio_larga({ maximo: MAXIMO_BIO }));
  }

  // Vacío se guarda como NULL y no como '': así «no puso bio» es un solo estado
  // y la plantilla no tiene que preguntar por los dos.
  await db.update(usuario)
    .set({ nombre, bio: bio || null })
    .where(eq(usuario.id, usuarioId));
}

/**
 * Elige qué paleta ve esta cuenta.
 *
 * Un valor que no está en la lista se guarda como `sistema` en vez de rechazarse:
 * viene de un `<select>`, así que un valor raro es una URL retocada a mano y no
 * un error que alguien pueda corregir leyendo un mensaje. Volver al
 * comportamiento por defecto es la respuesta correcta.
 */
export async function cambiarTema(usuarioId: number, valor: string) {
  const tema: Tema = (TEMAS as readonly string[]).includes(valor) ? (valor as Tema) : 'sistema';
  await db.update(usuario).set({ tema }).where(eq(usuario.id, usuarioId));
  return tema;
}

/**
 * Elige en qué idioma ve la interfaz esta cuenta.
 *
 * Misma tolerancia que `cambiarTema` y por la misma razón: un valor que no está
 * en la lista viene de un formulario retocado a mano, no de alguien que se
 * equivocó, así que se cae al comportamiento por defecto en vez de devolver un
 * error que nadie puede corregir.
 *
 * Acá ese defecto es NULO, o sea seguir al navegador. Es la única salida sensata
 * si alguien queda atrapado en un idioma que no entiende: el botón «Como el
 * navegador» manda exactamente esto.
 */
export async function cambiarIdioma(usuarioId: number, valor: string) {
  const idioma: Idioma | null = (IDIOMAS as readonly string[]).includes(valor)
    ? (valor as Idioma)
    : null;
  await db.update(usuario).set({ idioma }).where(eq(usuario.id, usuarioId));
  return idioma;
}

/**
 * Cambia la contraseña propia, exigiendo la actual.
 *
 * Pedir la actual no es ceremonia: sin eso, una sesión robada o un navegador
 * ajeno sin cerrar deja cambiar la contraseña y quedarse con la cuenta. Con
 * ella, quien tenga la sesión puede leer pero no apropiarse.
 */
export async function cambiarPasswordPropia(
  usuarioId: number, actual: string, nueva: string
) {
  if (nueva.length < MINIMO_PASSWORD) {
    throw new ErrorPerfil(m.dom_password_minimo({ minimo: MINIMO_PASSWORD }));
  }
  if (nueva === actual) throw new ErrorPerfil(m.dom_password_es_la_misma());

  const [u] = await db.select({ hash: usuario.hashPassword })
    .from(usuario).where(eq(usuario.id, usuarioId)).limit(1);
  if (!u) throw new ErrorPerfil(m.dom_cuenta_propia_no_existe());

  const clave = String(usuarioId);
  if (!intentosDeCambio.intentar(clave)) throw new ErrorPerfil(m.entrar_error_demasiados());

  if (!(await verificarPassword(u.hash, actual))) {
    throw new ErrorPerfil(m.dom_password_no_coincide());
  }
  intentosDeCambio.olvidar(clave);

  await db.update(usuario)
    .set({ hashPassword: await hashearPassword(nueva) })
    .where(eq(usuario.id, usuarioId));
  await anularEnlace(usuarioId);
}

/**
 * Anota el avatar nuevo y devuelve el que había, para que la ruta borre el
 * fichero viejo.
 *
 * Devuelve el anterior en vez de borrarlo acá porque este módulo no sabe dónde
 * está montado el volumen — eso lo resuelve la ruta con su variable de entorno,
 * igual que hace `/listas/[id]`. Y el orden importa: primero se escribe el
 * fichero nuevo, después se apunta la base, y solo entonces se borra el viejo.
 * Al revés, un fallo entre medio deja la base apuntando a un fichero que ya no
 * está.
 */
export async function ponerAvatar(usuarioId: number, nombre: string | null): Promise<string | null> {
  const [antes] = await db.select({ avatar: usuario.avatar })
    .from(usuario).where(eq(usuario.id, usuarioId)).limit(1);
  await db.update(usuario).set({ avatar: nombre }).where(eq(usuario.id, usuarioId));
  return antes?.avatar ?? null;
}

/**
 * El avatar de cualquier miembro, para servir el fichero.
 *
 * Devuelve el nombre sin comprobar quién pregunta: **en esta casa cualquiera con
 * sesión ve el avatar de cualquier miembro**, y es una decisión, no un descuido.
 * Un avatar no es contenido privado como la imagen de una lista privada —que sí
 * pasa por `verLista`—: es cómo se reconoce a alguien en un préstamo, en una
 * recomendación o al pie de una lista compartida. La guarda de sesión la pone la
 * ruta.
 */
export async function avatarDe(usuarioId: number): Promise<string | null> {
  const [u] = await db.select({ avatar: usuario.avatar })
    .from(usuario).where(eq(usuario.id, usuarioId)).limit(1);
  return u?.avatar ?? null;
}
