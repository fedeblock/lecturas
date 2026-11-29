import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';

/**
 * El respaldo de producción, con un `docker` de mentira delante en el PATH.
 *
 * Lo que importa es lo que hace con los ficheros: no dejar copias a medias y no
 * borrar jamás algo que no haya creado él.
 */
const GUION = new URL('../../scripts/respaldar.sh', import.meta.url).pathname;

let base: string;
let destino: string;

function respaldar(args: string[] = [], entorno: Record<string, string> = {}) {
  const r = spawnSync('bash', [GUION, ...args], {
    cwd: base,
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${join(base, 'bin')}:${process.env.PATH}`,
      RESPALDOS_DIR: destino,
      ...entorno
    }
  });
  return { codigo: r.status, salida: r.stdout + r.stderr };
}

const copias = () => readdirSync(destino).filter((n) => n.startsWith('lecturas-')).sort();

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'respaldar-'));
  destino = join(base, 'respaldos');
  mkdirSync(join(base, 'bin'));
  writeFileSync(
    join(base, 'bin', 'docker'),
    `#!/usr/bin/env bash
case "$*" in
  *pg_dump*) [ -n "\${FALLA:-}" ] && exit 1; echo "-- volcado" ;;
  *tar*) echo "contenido" ;;
esac
`
  );
  chmodSync(join(base, 'bin', 'docker'), 0o755);
});

afterEach(() => rmSync(base, { recursive: true, force: true }));

describe('respaldar', () => {
  it('guarda la base, las listas y los avatares en una carpeta nueva', () => {
    const r = respaldar(['--etiqueta', 'diario']);
    expect(r.codigo, r.salida).toBe(0);
    const [copia] = copias();
    expect(copia).toMatch(/^lecturas-\d{8}-\d{6}-diario$/);
    expect(readdirSync(join(destino, copia)).sort()).toEqual(['avatares.tar', 'base.sql.gz', 'listas.tar']);
    expect(gunzipSync(readFileSync(join(destino, copia, 'base.sql.gz'))).toString()).toContain('volcado');
  });

  it('conserva las N últimas de su etiqueta y no toca las demás', () => {
    for (const n of [
      'lecturas-20200101-000000-diario',
      'lecturas-20200102-000000-diario',
      'lecturas-20200103-000000-diario',
      'lecturas-20200101-000000-antes-despliegue',
      'una-copia-a-mano'
    ]) mkdirSync(join(destino, n), { recursive: true });
    writeFileSync(join(destino, 'antes-sincronizacion.sql.gz'), 'x');

    expect(respaldar(['--etiqueta', 'diario'], { RESPALDOS_CONSERVAR: '2' }).codigo).toBe(0);

    const todo = readdirSync(destino).sort();
    expect(todo).toContain('antes-sincronizacion.sql.gz');
    expect(todo).toContain('una-copia-a-mano');
    expect(todo).toContain('lecturas-20200101-000000-antes-despliegue');
    const diarias = copias().filter((n) => n.endsWith('-diario'));
    expect(diarias).toHaveLength(2);
    expect(diarias[0]).toBe('lecturas-20200103-000000-diario');
  });

  it('si el volcado falla no deja nada a medias ni borra las anteriores', () => {
    mkdirSync(join(destino, 'lecturas-20200101-000000-diario'), { recursive: true });
    const r = respaldar(['--etiqueta', 'diario'], { FALLA: '1', RESPALDOS_CONSERVAR: '1' });
    expect(r.codigo).not.toBe(0);
    expect(readdirSync(destino)).toEqual(['lecturas-20200101-000000-diario']);
  });

  // `docker compose exec -T` lee su entrada estándar. Si el guion llega por ahí
  // —`ssh servidor bash -s < respaldar.sh`—, se tragaba el resto y salía con 0
  // sin haber respaldado nada.
  it('funciona también si el guion le llega por la entrada estándar', () => {
    writeFileSync(
      join(base, 'bin', 'docker'),
      '#!/usr/bin/env bash\ncat >/dev/null\necho "-- volcado"\n'
    );
    const r = spawnSync('bash', ['-s', '--', '--etiqueta', 'diario'], {
      cwd: base,
      encoding: 'utf8',
      input: readFileSync(GUION, 'utf8'),
      env: { ...process.env, PATH: `${join(base, 'bin')}:${process.env.PATH}`, RESPALDOS_DIR: destino }
    });
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(copias()).toHaveLength(1);
  });

  it('rechaza una etiqueta que se saldría de la carpeta', () => {
    expect(respaldar(['--etiqueta', '../fuera']).codigo).not.toBe(0);
  });
});
