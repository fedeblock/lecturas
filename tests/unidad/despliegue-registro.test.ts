import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/*
  El script corre entero en un repositorio de usar y tirar, con `npm` y `ssh`
  reemplazados: falla en las pruebas antes de llegar a ningún servidor.
*/
describe('cuando el despliegue se corta en las pruebas', () => {
  it.each(['check', 'test'])('la salida de `%s` queda guardada y se dice dónde', (paso) => {
    const dir = mkdtempSync(join(tmpdir(), 'lecturas-despliegue-'));
    try {
      const bin = join(dir, 'bin');
      const repo = join(dir, 'repo');
      mkdirSync(bin);
      mkdirSync(join(repo, 'scripts'), { recursive: true });
      const simulado = (nombre: string, cuerpo: string) => {
        writeFileSync(join(bin, nombre), `#!/bin/sh\n${cuerpo}\n`);
        chmodSync(join(bin, nombre), 0o755);
      };
      simulado('npm', `
        case "$*" in
          *${paso}*) echo 'FALLO-SIMULADO por stdout'; echo 'FALLO-SIMULADO por stderr' >&2; exit 1 ;;
        esac`);
      simulado('node', 'echo v24.0.0');
      simulado('ssh', "echo 'no debía llegar al servidor' >&2; exit 99");

      copyFileSync('scripts/desplegar.sh', join(repo, 'scripts', 'desplegar.sh'));
      writeFileSync(join(repo, '.gitignore'), '.cache\n');
      const env = {
        PATH: `${bin}:${process.env.PATH}`,
        HOME: dir,
        NVM_DIR: join(dir, 'sin-nvm')
      };
      const git = (...args: string[]) =>
        execFileSync('git', ['-c', 'user.name=p', '-c', 'user.email=p@e.com', ...args], { cwd: repo, env });
      git('init', '-q', '-b', 'main');
      git('add', '-A');
      git('commit', '-qm', 'inicial');

      const r = spawnSync('bash', ['scripts/desplegar.sh'], { cwd: repo, env, encoding: 'utf8' });

      expect(r.status).toBe(1);
      expect(r.stderr).toContain('.cache/despliegue-pruebas.log');
      const registro = join(repo, '.cache', 'despliegue-pruebas.log');
      expect(existsSync(registro), 'no se guardó ningún registro').toBe(true);
      const guardado = readFileSync(registro, 'utf8');
      expect(guardado).toContain('FALLO-SIMULADO por stdout');
      expect(guardado).toContain('FALLO-SIMULADO por stderr');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
