import { spawnSync } from 'node:child_process';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../../src/lib/server/db';
import { usuario } from '../../src/lib/server/db/schema';
import { MINIMO_PASSWORD } from '../../src/lib/server/admin/usuarios';
import { limpiarTablas } from '../ayudas/db';

// El script entero, como lo corre quien instala: la primera cuenta es la de
// administrador y no pasa por ningún formulario.
const crearAdmin = (password: string) =>
  spawnSync('node', ['--experimental-strip-types', 'scripts/crear-admin.ts', 'Ana', 'ana@ejemplo.com', password], {
    env: { ...process.env, DATABASE_URL: process.env.DATABASE_URL_TEST },
    encoding: 'utf8'
  });

describe('crear-admin', () => {
  beforeEach(limpiarTablas);

  it('no crea la cuenta con una contraseña más corta que el mínimo', async () => {
    const r = crearAdmin('x'.repeat(MINIMO_PASSWORD - 1));
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain(String(MINIMO_PASSWORD));
    expect(await db.select().from(usuario)).toHaveLength(0);
  });

  it('la crea con una del mínimo justo', async () => {
    const r = crearAdmin('x'.repeat(MINIMO_PASSWORD));
    expect(r.status, r.stderr).toBe(0);
    expect(await db.select().from(usuario)).toHaveLength(1);
  });
});
