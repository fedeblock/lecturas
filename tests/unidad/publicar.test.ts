import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * Nada llega al repositorio público sin haber pasado por aceptación.
 *
 * Se corren los guiones de verdad contra un repositorio de usar y tirar, con otro
 * repositorio «bare» haciendo de GitHub: lo que se comprueba es lo que llegó
 * allá, no lo que el guion dice que hizo.
 */
const RAIZ = new URL('../../', import.meta.url).pathname;

let base: string;
let repo: string;
let remoto: string;
let aceptacion: string;

const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim();
const enRemoto = () =>
  execFileSync('git', ['for-each-ref', '--format=%(refname)'], { cwd: remoto, encoding: 'utf8' }).trim();

function correr(guion: string, args: string[], entorno: Record<string, string> = {}) {
  const r = spawnSync('bash', [`scripts/${guion}`, ...args], {
    cwd: repo,
    encoding: 'utf8',
    env: { ...process.env, ACEPTACION_DIR: aceptacion, PUBLICAR_PRUEBAS: 'true', ...entorno }
  });
  return { codigo: r.status, salida: r.stdout + r.stderr };
}

function confirmar(mensaje: string) {
  writeFileSync(join(repo, 'cambio.txt'), mensaje);
  git('add', '-A');
  git('commit', '-qm', mensaje);
  return git('rev-parse', 'HEAD');
}

/** Como si ese commit se hubiera montado en aceptación. */
function montado(commit: string) {
  mkdirSync(aceptacion, { recursive: true });
  writeFileSync(join(aceptacion, 'cargado'), commit + '\n');
}

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'publicar-'));
  repo = join(base, 'repo');
  remoto = join(base, 'publico.git');
  aceptacion = join(base, 'aceptacion');
  mkdirSync(join(repo, 'scripts'), { recursive: true });
  for (const g of ['publicar.sh', 'aceptacion.sh']) {
    copyFileSync(join(RAIZ, 'scripts', g), join(repo, 'scripts', g));
  }
  execFileSync('git', ['init', '-q', '--bare', remoto]);
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 'prueba@ejemplo.com');
  git('config', 'user.name', 'Prueba');
  git('config', 'core.hooksPath', '/dev/null');
  git('remote', 'add', 'github', remoto);
  confirmar('inicial');
});

afterEach(() => rmSync(base, { recursive: true, force: true }));

describe('aprobar en aceptación', () => {
  it('sin nada montado no hay qué aprobar', () => {
    const r = correr('aceptacion.sh', ['aprobar']);
    expect(r.codigo).not.toBe(0);
    expect(existsSync(join(aceptacion, 'aprobado'))).toBe(false);
  });

  it('aprueba exactamente el commit montado', () => {
    const commit = git('rev-parse', 'HEAD');
    montado(commit);
    confirmar('posterior');
    expect(correr('aceptacion.sh', ['aprobar']).codigo).toBe(0);
    expect(readFileSync(join(aceptacion, 'aprobado'), 'utf8').trim()).toBe(commit);
  });

  it('sin semilla se detiene antes de tocar Docker y lo dice', () => {
    const r = correr('aceptacion.sh', []);
    expect(r.codigo).not.toBe(0);
    expect(r.salida).toContain('semilla');
  });
});

describe('publicar', () => {
  const aprobarHead = () => {
    montado(git('rev-parse', 'HEAD'));
    expect(correr('aceptacion.sh', ['aprobar']).codigo).toBe(0);
  };
  const publicar = (version = 'v1.0.0', entorno: Record<string, string> = {}) =>
    correr('publicar.sh', [version, '--sin-desplegar'], entorno);

  it('sin aprobación no sube nada', () => {
    const r = publicar();
    expect(r.codigo).not.toBe(0);
    expect(r.salida).toContain('aceptación');
    expect(enRemoto()).toBe('');
  });

  it('un commit posterior al aprobado no pasa', () => {
    aprobarHead();
    confirmar('sin aceptar');
    expect(publicar().codigo).not.toBe(0);
    expect(enRemoto()).toBe('');
  });

  it('con cambios sin commitear no sube', () => {
    aprobarHead();
    writeFileSync(join(repo, 'cambio.txt'), 'a medias');
    expect(publicar().codigo).not.toBe(0);
    expect(enRemoto()).toBe('');
  });

  it('desde otra rama no sube', () => {
    git('switch', '-qc', 'otra');
    aprobarHead();
    expect(publicar().codigo).not.toBe(0);
    expect(enRemoto()).toBe('');
  });

  it('exige una versión como v1.2.3', () => {
    aprobarHead();
    for (const mala of ['1.0.0', 'v1.0', 'ultima', '']) expect(publicar(mala).codigo).not.toBe(0);
    expect(enRemoto()).toBe('');
  });

  it('si las pruebas fallan no etiqueta ni sube', () => {
    aprobarHead();
    expect(publicar('v1.0.0', { PUBLICAR_PRUEBAS: 'false' }).codigo).not.toBe(0);
    expect(enRemoto()).toBe('');
    expect(git('tag')).toBe('');
  });

  it('aprobado sube main y la etiqueta, y se puede reintentar', () => {
    aprobarHead();
    const r = publicar();
    expect(r.codigo, r.salida).toBe(0);
    expect(enRemoto().split('\n')).toEqual(['refs/heads/main', 'refs/tags/v1.0.0']);
    expect(publicar().codigo).toBe(0);
  });

  it('no reutiliza una versión de otro commit', () => {
    aprobarHead();
    publicar();
    confirmar('siguiente');
    aprobarHead();
    expect(publicar().codigo).not.toBe(0);
  });
});
