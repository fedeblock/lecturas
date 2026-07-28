// El primer usuario: no se puede crear desde la interfaz porque no hay
// registro público (ver docs/despliegue.md — dar de alta una cuenta es una
// decisión de confianza, no un trámite).
//
// Se ejecuta con `docker compose exec web node --experimental-strip-types
// scripts/crear-admin.ts <nombre> <email> <password> [hogar]`.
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

const [nombre, email, password, nombreHogar] = process.argv.slice(2);
if (!nombre || !email || !password) {
  console.error('Uso: node --experimental-strip-types scripts/crear-admin.ts <nombre> <email> <password> [hogar]');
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
const [casa] = await sql<{ id: number; nombre: string }[]>`
  insert into hogar (nombre) values (${nombreHogar ?? `Casa de ${nombre}`})
  returning id, nombre
`;
await sql`
  insert into usuario (nombre, email, hash_password, rol, hogar_id)
  values (${nombre}, ${email.toLowerCase()}, ${hashPassword}, 'admin', ${casa.id})
`;

console.log(`Administrador ${email.toLowerCase()} creado en el hogar "${casa.nombre}".`);
await sql.end();
process.exit(0);
