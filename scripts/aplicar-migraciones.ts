import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';

// Aplica en orden las migraciones versionadas en ./drizzle contra DATABASE_URL.
//
// Pensado para ejecutarse dentro del contenedor `web` ya en marcha
// (`docker compose exec web ...`): ahí DATABASE_URL ya está en el entorno
// porque lo pone `docker-compose.yml`, así que este script no depende de
// dotenv (que es una dependencia de desarrollo y no viaja en la imagen de
// producción — ver Dockerfile).
//
// No usamos `drizzle-kit migrate` porque drizzle-kit es una devDependency:
// no está en la imagen tras `npm prune --omit=dev`. El migrador
// programático de drizzle-orm/postgres-js sí es una dependencia de
// producción y solo necesita la carpeta ./drizzle, que el Dockerfile ya
// copia.
const url = process.env.DATABASE_URL;
if (!url) {
  console.error('Falta DATABASE_URL en el entorno.');
  process.exit(1);
}

const sql = postgres(url, { max: 1 });
await migrate(drizzle(sql), { migrationsFolder: './drizzle' });
await sql.end();
console.log('Migraciones aplicadas.');
process.exit(0);
