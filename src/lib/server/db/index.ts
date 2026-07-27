import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema';

const url = process.env.NODE_ENV === 'test'
  ? process.env.DATABASE_URL_TEST
  : process.env.DATABASE_URL;

if (!url) throw new Error('Falta DATABASE_URL (o DATABASE_URL_TEST en tests)');

export const cliente = postgres(url, { max: 10 });
export const db = drizzle(cliente, { schema });
