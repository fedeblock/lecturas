import { sql } from 'drizzle-orm';
import { db } from '../../src/lib/server/db';

// Vacía todas las tablas de datos respetando las claves foráneas.
// TRUNCATE ... CASCADE es más rápido que borrar tabla por tabla y no
// depende del orden de dependencias.
export async function limpiarTablas() {
  const filas = await db.execute(sql`
    select tablename from pg_tables
    where schemaname = 'public' and tablename <> '__drizzle_migrations'
  `);
  if (filas.length === 0) return;
  const nombres = filas.map((f) => `"${f.tablename}"`).join(', ');
  await db.execute(sql.raw(`truncate table ${nombres} restart identity cascade`));
}
