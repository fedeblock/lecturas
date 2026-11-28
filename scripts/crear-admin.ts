// El primer usuario: no se puede crear desde la interfaz porque no hay
// registro público (dar de alta una cuenta es una
// decisión de confianza, no un trámite).
//
// Se ejecuta con `docker compose exec web node --experimental-strip-types
// scripts/crear-admin.ts <nombre> <email> <password> [localizacion]`.
//
// `[localizacion]` es un id numérico o un nombre. Antes SIEMPRE creaba una localización
// nuevo, así que dar de alta a la segunda persona de la familia producía en
// silencio dos casas en vez de sumarla a la que ya existía. Ahora:
//   - número  -> se une a esa localización; si no existe, el script falla.
//   - nombre  -> se une a la localización que se llame así; si no hay ninguno, lo crea.
//   - ausente -> crea "Casa de <nombre>", como antes.
//
// Este script es autocontenido a propósito y no importa nada de src/lib:
// scripts/ vive fuera de src/, y sin bundler Node resuelve los módulos ES
// de forma estricta (no infiere extensión de archivo ni index de
// directorio) — un `import { db } from '../src/lib/server/db'` falla en
// tiempo de ejecución con ERR_UNSUPPORTED_DIR_IMPORT porque
// 'src/lib/server/db' es un directorio, no un archivo. Duplicar aquí la
// conexión y el hash es más simple y más robusto que copiar src/lib/server
// entero a la imagen y arriesgar el mismo problema en cascada con sus
// propios imports relativos.
//
// Los parámetros de argon2id son los mismos que usa
// src/lib/server/auth/password.ts (recomendados por OWASP: 19 MiB, 2
// iteraciones, paralelismo 1) — si esos cambian, cambiar también aquí.
import postgres from 'postgres';
import { hash } from '@node-rs/argon2';

const OPCIONES_ARGON2 = { memoryCost: 19456, timeCost: 2, parallelism: 1 };

const [nombre, email, password, nombreLocalizacion] = process.argv.slice(2);
if (!nombre || !email || !password) {
  console.error('Uso: node --experimental-strip-types scripts/crear-admin.ts <nombre> <email> <password> [localizacion]');
  process.exit(1);
}

// El mismo mínimo que `MINIMO_PASSWORD` de src/lib/server/admin/usuarios.ts,
// repetido por lo mismo que las opciones de argon2: si cambia, cambiar acá.
const MINIMO_PASSWORD = 8;
if (password.length < MINIMO_PASSWORD) {
  console.error(`La contraseña necesita al menos ${MINIMO_PASSWORD} caracteres.`);
  process.exit(1);
}

// DATABASE_URL ya está en el entorno del contenedor `web` (lo pone
// docker-compose.yml) — no depende de dotenv, que es una dependencia de
// desarrollo y no viaja en la imagen de producción tras
// `npm prune --omit=dev` en el Dockerfile.
const url = process.env.DATABASE_URL;
if (!url) {
  console.error('Falta DATABASE_URL en el entorno.');
  process.exit(1);
}

const sql = postgres(url, { max: 1 });

const hashPassword = await hash(password, OPCIONES_ARGON2);

async function resolverLocalizacion(): Promise<{ id: number; nombre: string; creado: boolean }> {
  // Un id: se une a la localización existente, y si no existe se aborta en vez de
  // crear uno con "12" de nombre.
  if (nombreLocalizacion !== undefined && /^\d+$/.test(nombreLocalizacion)) {
    const [casa] = await sql<{ id: number; nombre: string }[]>`
      select id, nombre from localizacion where id = ${Number(nombreLocalizacion)}
    `;
    if (!casa) {
      console.error(`No existe la localización con id ${nombreLocalizacion}. Localizaciones disponibles:`);
      const todos = await sql<{ id: number; nombre: string }[]>`select id, nombre from localizacion order by id`;
      for (const h of todos) console.error(`  ${h.id}  ${h.nombre}`);
      await sql.end();
      process.exit(1);
    }
    return { ...casa, creado: false };
  }

  // Un nombre: se une a la localización que ya se llame así, o lo crea.
  const buscado = nombreLocalizacion ?? `Casa de ${nombre}`;
  const [existente] = await sql<{ id: number; nombre: string }[]>`
    select id, nombre from localizacion where nombre = ${buscado}
  `;
  if (existente) return { ...existente, creado: false };

  const [nueva] = await sql<{ id: number; nombre: string }[]>`
    insert into localizacion (nombre) values (${buscado}) returning id, nombre
  `;
  return { ...nueva, creado: true };
}

const casa = await resolverLocalizacion();
await sql`
  insert into usuario (nombre, email, hash_password, rol, localizacion_id)
  values (${nombre}, ${email.toLowerCase()}, ${hashPassword}, 'admin', ${casa.id})
`;

console.log(
  `Administrador ${email.toLowerCase()} creado en la localización "${casa.nombre}" (id ${casa.id})` +
  `${casa.creado ? ', recién creado' : ', que ya existía'}.`
);
await sql.end();
process.exit(0);
