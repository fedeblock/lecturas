import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { existsSync, readdirSync } from 'node:fs';
import 'dotenv/config';

const CARPETA_MIGRACIONES = './drizzle';

// Crea lecturas_test desde cero y habilita las extensiones que necesita el
// resolvedor. Se ejecuta una vez antes de toda la suite, no por fichero.
export default async function prepararTestDb() {
  const admin = postgres(process.env.DATABASE_URL!, { max: 1 });
  await admin`drop database if exists lecturas_test`;
  await admin`create database lecturas_test`;
  await admin.end();

  const test = postgres(process.env.DATABASE_URL_TEST!, { max: 1 });
  await test`create extension if not exists pg_trgm`;
  await test`create extension if not exists unaccent`;
  await test`create extension if not exists vector`;

  // En la tarea 1 todavía no hay migraciones versionadas (./drizzle no
  // existe). A partir de la tarea 2, drizzle-kit generate las va dejando
  // ahí y se aplican aquí automáticamente, sin tocar este script.
  if (existsSync(CARPETA_MIGRACIONES) && readdirSync(CARPETA_MIGRACIONES).length > 0) {
    await migrate(drizzle(test), { migrationsFolder: CARPETA_MIGRACIONES });
  }

  await test.end();
}
