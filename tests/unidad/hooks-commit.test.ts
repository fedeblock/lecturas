import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

/*
  Los hooks de commit, ejecutados por `git` de verdad en un repositorio de usar y
  tirar. Los términos de acá son inventados: los reales viven en un fichero
  ignorado y no pueden escribirse en una prueba que se publica.
*/
const TERMINO = 'servidor-secreto.invalid';

describe('un commit no se lleva nada privado', () => {
  let repo: string;
  let env: Record<string, string>;

  const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, env, encoding: 'utf8' });
  const escribir = (ruta: string, contenido: string) => {
    mkdirSync(join(repo, ruta, '..'), { recursive: true });
    writeFileSync(join(repo, ruta), contenido);
  };
  const commit = (mensaje = 'cambio') =>
    spawnSync('git', ['commit', '-m', mensaje], { cwd: repo, env, encoding: 'utf8' });
  const lista = () =>
    escribir('docs/terminos-privados.local.json', JSON.stringify({ historial: [TERMINO], arbol: [] }));

  beforeEach(() => {
    repo = mkdtempSync(join(tmpdir(), 'lecturas-hooks-'));
    env = {
      PATH: process.env.PATH!,
      HOME: repo,
      GIT_AUTHOR_NAME: 'Prueba',
      GIT_AUTHOR_EMAIL: 'prueba@e.com',
      GIT_COMMITTER_NAME: 'Prueba',
      GIT_COMMITTER_EMAIL: 'prueba@e.com'
    };
    git('init', '-q', '-b', 'main');
    mkdirSync(join(repo, 'scripts', 'hooks'), { recursive: true });
    for (const f of readdirSync('scripts/hooks')) {
      copyFileSync(join('scripts/hooks', f), join(repo, 'scripts', 'hooks', f));
      chmodSync(join(repo, 'scripts', 'hooks', f), 0o755);
    }
    escribir('.gitignore', '.env\ndocs/*\n');
    lista();
    git('config', 'core.hooksPath', 'scripts/hooks');
    git('add', '.gitignore', 'scripts');
  });

  afterEach(() => rmSync(repo, { recursive: true, force: true }));

  it('deja pasar un cambio limpio', () => {
    const r = commit();
    expect(r.status, r.stderr).toBe(0);
  });

  it('rechaza un término privado escrito en un archivo', () => {
    escribir('src/a.ts', `// vive en ${TERMINO}\n`);
    git('add', 'src');
    const r = commit();
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain('src/a.ts');
  });

  it('rechaza un término privado en el mensaje', () => {
    const r = commit(`despliega en ${TERMINO}`);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain('mensaje');
  });

  // Con `-m` y `-F` git NO quita las líneas comentadas: quedan en el historial.
  it.each([
    ['una línea que empieza por #', `cambio\n\n# ${TERMINO}`],
    ['texto bajo una línea de tijeras', `cambio\n\n# ------------------------ >8 ------------------------\n${TERMINO}`]
  ])('rechaza un término privado en %s del mensaje', (_caso, mensaje) => {
    const r = commit(mensaje);
    expect(r.status, git('log', '--all', '--format=%B')).not.toBe(0);
  });

  // La autoría es de las personas: ni autores ni coautores que sean herramientas.
  it.each([
    'Co-Authored-By: Claude Sonnet <noreply@anthropic.com>',
    'co-authored-by: claude <x@y.z>',
    'Co-authored-by: Otro nombre <noreply@anthropic.com>'
  ])('rechaza la coautoría de una herramienta: %s', (linea) => {
    const r = commit(`cambio\n\n${linea}`);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain('coautor');
  });

  it('deja pasar la coautoría de una persona', () => {
    const r = commit('cambio\n\nCo-Authored-By: Ana Pérez <ana@ejemplo.com>');
    expect(r.status, r.stderr).toBe(0);
  });

  it('rechaza un término privado en un autor dado con --author', () => {
    const r = spawnSync('git', ['commit', '-m', 'cambio', `--author=Otra <otra@${TERMINO}>`], {
      cwd: repo, env, encoding: 'utf8'
    });
    expect(r.status).not.toBe(0);
  });

  it('rechaza un término privado cuando un archivo pasa a ser un enlace', () => {
    escribir('enlace', 'texto\n');
    git('add', 'enlace');
    expect(commit().status).toBe(0);
    rmSync(join(repo, 'enlace'));
    symlinkSync(`/srv/${TERMINO}`, join(repo, 'enlace'));
    git('add', 'enlace');
    expect(commit().status).not.toBe(0);
  });

  it('con la lista vacía no deja commitear', () => {
    escribir('docs/terminos-privados.local.json', '{ "historial": [], "arbol": [] }');
    expect(commit().status).not.toBe(0);
  });

  it('rechaza un archivo ignorado que se forzó', () => {
    escribir('docs/plan.md', 'plan\n');
    git('add', '-f', 'docs/plan.md');
    const r = commit();
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain('docs/plan.md');
  });

  it('rechaza firmar con un correo privado', () => {
    env.GIT_AUTHOR_EMAIL = `alguien@${TERMINO}`;
    const r = commit();
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain('autor');
  });

  it('sin la lista de términos no deja commitear', () => {
    rmSync(join(repo, 'docs', 'terminos-privados.local.json'));
    const r = commit();
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain('terminos-privados.local.json');
  });
});
