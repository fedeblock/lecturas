import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('registro del entorno durante el despliegue', () => {
  it('no muestra valores privados, tampoco URLs ni variantes válidas de dotenv', () => {
    const script = readFileSync('scripts/desplegar.sh', 'utf8');
    const inicio = script.indexOf('ssh "$HOST" "', script.indexOf('paso "Comprobando el .env del servidor"'));
    const fin = script.indexOf('\n"\n', inicio);
    expect(inicio).toBeGreaterThan(0);
    expect(fin).toBeGreaterThan(inicio);
    const bloque = script.slice(inicio + 'ssh "$HOST" "'.length, fin);
    const dir = mkdtempSync(join(tmpdir(), 'lecturas-env-'));
    try {
      writeFileSync(join(dir, '.env'), [
        'ORIGIN=https://example.invalid',
        'SMTP_PASS=privado-smtp',
        'SMTP_PASS = privado-espacios',
        'export SMTP_PASS=privado-export',
        'DATABASE_URL=postgres://usuario:privado-url@localhost/base',
        'BREVO_API_KEY=privado-api'
      ].join('\n'));
      // Reproduce las dos capas de shell del bloque SSH, sin conectar a ningún host.
      const salida = execFileSync('bash', ['-c', 'DIR="$1"; bash -c "' + bloque + '"', 'prueba', dir], { encoding: 'utf8' });
      expect(salida).not.toContain('privado-');
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});
