import { expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
function listar(config:string, proyecto?:string) {
  return execFileSync(process.execPath,['./node_modules/@playwright/test/cli.js','test','--config='+config,'--list',...(proyecto?['--project='+proyecto]:[]),'opds.*spec.ts'],{cwd:new URL('../../',import.meta.url),encoding:'utf8',timeout:30_000});
}
it('la suite habitual no descubre el recorrido que requiere una biblioteca OPDS propia',()=>{
  const habitual=listar('playwright.config.ts','castellano');
  expect(habitual).toContain('opds-perfil.spec.ts');expect(habitual).not.toContain('opds.spec.ts');
  const dedicada=listar('playwright.opds.config.ts');
  expect(dedicada).toContain('opds-perfil.spec.ts');expect(dedicada).toContain('opds.spec.ts');
});
