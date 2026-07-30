/**
 * Administración de cuentas desde la línea de comandos.
 *
 * A diferencia de `crear-admin.ts`, este script NO reimplementa nada: llama a
 * los mismos servicios de `src/lib/server/admin/usuarios.ts` que usaría una
 * pantalla de administración. Así la validación de contraseña, la
 * normalización del email, el rechazo de duplicados y los parámetros de
 * argon2 existen en un solo lugar y no pueden desincronizarse.
 *
 * Para que los imports de `src/lib` funcionen fuera del bundler de Vite hace
 * falta el hook de `scripts/lib/`, así que se invoca con `--import`:
 *
 *   node --experimental-strip-types --import ./scripts/lib/registrar-hooks.mjs \
 *        scripts/usuarios.ts <orden> …
 *
 * O más corto, con el atajo de package.json:
 *
 *   npm run usuarios -- <orden> …
 *
 * Y dentro del contenedor:
 *
 *   docker compose exec web node --experimental-strip-types \
 *     --import ./scripts/lib/registrar-hooks.mjs scripts/usuarios.ts <orden> …
 */
import { cliente } from '../src/lib/server/db/index.ts';
import {
  ErrorAltaUsuario, asegurarLocalizacion, cambiarActivo, crearUsuario,
  estadisticasUsuarios, localizacionesDisponibles, usuarioPorEmail
} from '../src/lib/server/admin/usuarios.ts';

const AYUDA = `
Administración de cuentas de BlockReads.

  crear <nombre> <email> <password> [localizacion] [--admin]
      Da de alta una cuenta. [localizacion] es un id o un nombre: si es un nombre que
      no existe, se crea; si es un id que no existe, se aborta. Sin [localizacion] se
      usa "Casa de <nombre>".
      La PRIMERA cuenta de la base se crea siempre como admin, porque si no
      nadie podría administrar nada.

  listar
      Todas las cuentas con su localización, su rol y su actividad de lectura.

  activar <email>
  desactivar <email>
      Corta o devuelve el acceso. Nunca borra: borrar una cuenta se lleva por
      delante sus lecturas, sus notas y sus listas.

  localizaciones
      Las localizaciones existentes con su id.
`.trim();

function salir(mensaje: string, codigo = 1): never {
  console.error(mensaje);
  process.exit(codigo);
}

async function crear(args: string[]) {
  const admin = args.includes('--admin');
  const posicionales = args.filter((a) => !a.startsWith('--'));
  const [nombre, email, password, localizacion] = posicionales;

  if (!nombre || !email || !password) {
    salir('Faltan argumentos.\n\n' + AYUDA);
  }

  // La primera cuenta manda: sin un admin no hay quien entre a /admin ni quien
  // dé de alta a nadie más.
  const existentes = await estadisticasUsuarios();
  const esLaPrimera = existentes.length === 0;
  const rol = esLaPrimera || admin ? 'admin' : 'miembro';

  const casa = await asegurarLocalizacion(localizacion ?? `Casa de ${nombre.trim()}`);
  const creado = await crearUsuario({ nombre, email, password, rol, localizacionId: casa.id });

  console.log(
    `${creado.rol === 'admin' ? 'Administrador' : 'Miembro'} ${creado.email} (id ${creado.id}) ` +
    `creado en la localización "${casa.nombre}" (id ${casa.id}), ` +
    `${casa.recienCreado ? 'recién creado' : 'que ya existía'}.`
  );
  if (esLaPrimera && !admin) {
    console.log('Es la primera cuenta de la base, así que se creó como admin.');
  }
}

async function listar() {
  const usuarios = await estadisticasUsuarios();
  if (usuarios.length === 0) {
    console.log('No hay ninguna cuenta todavía.');
    return;
  }

  for (const u of usuarios) {
    const estado = u.activo ? '' : '  [DESACTIVADA]';
    const media = u.valoracionMedia === null ? '—' : u.valoracionMedia.toFixed(2);
    console.log(
      `${String(u.id).padStart(3)}  ${u.email.padEnd(30)} ${u.rol.padEnd(8)} ` +
      `${u.localizacionNombre}${estado}`
    );
    console.log(
      `     leyendo ${u.leyendo} · terminados ${u.terminados} · pendientes ${u.pendientes} ` +
      `· abandonados ${u.abandonados} · notas ${u.notas} · valoración media ${media}`
    );
  }
}

async function cambiar(email: string | undefined, activo: boolean) {
  if (!email) salir('Falta el email.\n\n' + AYUDA);

  const u = await usuarioPorEmail(email);
  if (!u) salir(`No hay ninguna cuenta con el email ${email}.`);

  if (u.activo === activo) {
    console.log(`${u.email} ya estaba ${activo ? 'activa' : 'desactivada'}. Sin cambios.`);
    return;
  }

  await cambiarActivo(u.id, activo);
  console.log(`${u.email} ${activo ? 'activada' : 'desactivada'}.`);
  if (!activo) {
    // `validarSesion` exige `activo`, así que no hace falta cerrar sesiones a
    // mano: la siguiente petición de esa persona ya no vale.
    console.log('Sus sesiones abiertas dejan de valer en la petición siguiente.');
  }
}

async function localizaciones() {
  const casas = await localizacionesDisponibles();
  if (casas.length === 0) {
    console.log('No hay ninguna localización todavía. La primera se crea con la primera cuenta.');
    return;
  }
  for (const h of casas) console.log(`${String(h.id).padStart(3)}  ${h.nombre}`);
}

async function main() {
  const [orden, ...args] = process.argv.slice(2);

  try {
    switch (orden) {
      case 'crear': await crear(args); break;
      case 'listar': await listar(); break;
      case 'activar': await cambiar(args[0], true); break;
      case 'desactivar': await cambiar(args[0], false); break;
      case 'localizaciones': await localizaciones(); break;
      case undefined:
      case '--ayuda':
      case '-h':
        console.log(AYUDA);
        break;
      default:
        salir(`Orden desconocida: ${orden}\n\n` + AYUDA);
    }
  } catch (error) {
    // Un ErrorAltaUsuario es un mensaje pensado para una persona: se muestra
    // tal cual, sin la pila.
    if (error instanceof ErrorAltaUsuario) salir(error.message);
    throw error;
  } finally {
    // Sin esto el proceso queda colgado: el pool de `postgres` mantiene la
    // conexión abierta.
    await cliente.end();
  }
}

main();
