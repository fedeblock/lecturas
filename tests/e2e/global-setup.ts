import 'dotenv/config';
import postgres from 'postgres';

/**
 * Deja lecturas_e2e lista para la suite E2E: la recrea desde cero, habilita
 * las extensiones que el resolvedor y la búsqueda necesitan, aplica las
 * migraciones y siembra los datos fijos (Fede, su localización, un sitio).
 *
 * No reutiliza lecturas_test: el globalSetup de vitest la borra y recrea en
 * cada corrida de `npm test`, así que correr las dos suites a la vez —o una
 * después de la otra sin querer— las haría pisarse.
 *
 * Orden de Playwright verificado en node_modules/playwright/lib/runner/index.js
 * (createGlobalSetupTasks): el plugin de webServer arranca ANTES que este
 * globalSetup, no después. No observamos ninguna conexión temprana a la base
 * durante el healthcheck de arranque (el pool de `postgres` es perezoso, y
 * ningún test corre hasta que este archivo termina), pero por si acaso el
 * DROP usa WITH (FORCE) como cinturón y tirantes: verificado con dos
 * corridas seguidas de `npm run test:e2e`, sin fallos.
 */
export default async function globalSetup() {
  const DATABASE_URL = process.env.DATABASE_URL;
  const DATABASE_URL_E2E = process.env.DATABASE_URL_E2E;
  if (!DATABASE_URL || !DATABASE_URL_E2E) {
    throw new Error('Faltan DATABASE_URL o DATABASE_URL_E2E (ver .env.example).');
  }

  const admin = postgres(DATABASE_URL, { max: 1 });
  await admin`drop database if exists lecturas_e2e with (force)`;
  await admin`create database lecturas_e2e`;
  await admin.end();

  const e2e = postgres(DATABASE_URL_E2E, { max: 1 });
  await e2e`create extension if not exists pg_trgm`;
  await e2e`create extension if not exists unaccent`;
  await e2e.end();

  // src/lib/server/db elige DATABASE_URL_TEST cuando NODE_ENV === 'test', y
  // este globalSetup necesita la otra rama (DATABASE_URL) para terminar
  // apuntando a lecturas_e2e. En vez de mutar NODE_ENV en silencio, se niega
  // a correr si el proceso ya lo trae en 'test': mejor un error legible acá
  // que un seed corriendo calladamente contra lecturas_test.
  if (process.env.NODE_ENV === 'test') {
    throw new Error('No corras la suite E2E con NODE_ENV=test: usaría lecturas_test, no lecturas_e2e.');
  }

  // A partir de acá, cualquier módulo que importe '$lib/server/db' debe
  // hacerlo con `process.env.DATABASE_URL` ya apuntando a lecturas_e2e — por
  // eso los imports de abajo son dinámicos: un import estático arriba de
  // este archivo se resolvería antes de que la asignación de abajo corra.
  process.env.DATABASE_URL = DATABASE_URL_E2E;

  const { migrate } = await import('drizzle-orm/postgres-js/migrator');
  const { db, cliente } = await import('../../src/lib/server/db');
  await migrate(db, { migrationsFolder: './drizzle' });

  const { sembrarE2E } = await import('./sembrar');
  await sembrarE2E();
  if (process.env.OPDS_E2E === '1') {
    const { sembrarOpds } = await import('./opds-sembrar');
    await sembrarOpds();
  }

  await cliente.end();
}
