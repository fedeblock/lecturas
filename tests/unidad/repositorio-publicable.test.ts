import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * El repositorio se puede publicar sin llevarse cosas que no le pertenecen.
 *
 * Cuatro comprobaciones, y la tercera es la que de verdad importa: las otras
 * pasan con un `git rm --cached` que no purgó nada del historial, y quien clone
 * se llevaría igual los 7,6 MB de imágenes y la clave.
 *
 * Se comprueba con `git` de verdad y no leyendo el disco: lo que se publica es
 * lo que git tiene, no lo que hay en la carpeta.
 */

const RAIZ = new URL('../../', import.meta.url).pathname;

const git = (...args: string[]) =>
  execFileSync('git', args, { cwd: RAIZ, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

/**
 * Lo que no puede aparecer ni en el árbol ni en el historial se lee de un
 * fichero IGNORADO, y no se escribe acá.
 *
 * Estuvo acá, con cada término partido en dos para esquivar la purga. Servía
 * para eso, pero este archivo se publica: quien lo leyera juntaba las mitades.
 * Una guarda no puede llevar escrito lo que guarda.
 *
 * El formato es `{ "historial": [...], "arbol": [...] }`:
 *   - `historial` se busca en los archivos, en todos los commits y en los mensajes;
 *   - `arbol` solo en los archivos actuales. Es para lo que ya salió de la punta
 *     y todavía no del historial.
 *
 * Sin el fichero —un clon ajeno, que no tiene nada que proteger— la búsqueda de
 * términos se salta; las demás comprobaciones corren igual.
 */
const FICHERO_TERMINOS = join(RAIZ, 'docs/terminos-privados.local.json');
const hayTerminos = existsSync(FICHERO_TERMINOS);
const terminos: { historial?: string[]; arbol?: string[] } = hayTerminos
  ? JSON.parse(readFileSync(FICHERO_TERMINOS, 'utf8'))
  : {};

const PURGADOS = terminos.historial ?? [];
const PURGADOS_EN_CONTENIDO = [...PURGADOS, ...(terminos.arbol ?? [])];

/**
 * De `docs/` solo se publica esta lista. Lo demás —planes, specs, bitácoras de
 * despliegue— son documentos de trabajo: viven en disco y no se versionan.
 */
const DOCS_PUBLICOS = [
  'docs/capturas/explorar.jpg',
  'docs/capturas/ficha.jpg',
  'docs/capturas/inicio.jpg',
  'docs/enviar-ebooks-por-correo.md',
  'docs/enviar-ebooks-por-correo.en.md',
  'docs/integracion-enriquecimiento-semantica.md',
  'docs/integracion-enriquecimiento-semantica.en.md'
];

const esInterno = (ruta: string) =>
  ruta.startsWith('.claude/') ||
  ruta.startsWith('.superpowers/') ||
  (ruta.startsWith('docs/') && !DOCS_PUBLICOS.includes(ruta));

describe('el repositorio se puede publicar', () => {
  it('no versiona documentos internos', () => {
    const versionados = git('ls-files', '.claude', '.superpowers', 'docs')
      .split('\n')
      .filter((r) => r && esInterno(r));
    expect(versionados, `siguen versionados:\n${versionados.join('\n')}`).toEqual([]);
  });

  it.skipIf(!hayTerminos)('ningún término privado está en el árbol de trabajo', () => {
    const fugas: string[] = [];
    for (const termino of PURGADOS_EN_CONTENIDO) {
      // `git grep` recorre solo lo versionado, que es exactamente lo que se
      // publica: un `grep` del disco señalaría archivos ignorados.
      //
      // Sin excluir este archivo: no lleva ningún término escrito, y una
      // exclusión escondería el día que alguien escriba uno acá.
      let salida = '';
      try {
        salida = git('grep', '-IlF', '-e', termino, '--', '.');
      } catch {
        // `git grep` sale con 1 cuando no encuentra nada: eso es lo que se busca.
      }
      if (salida.trim()) fugas.push(`«${termino}» en:\n${salida.trim()}`);
    }
    expect(fugas, `términos purgados en el árbol:\n${fugas.join('\n')}`).toEqual([]);
  });

  it('ningún término purgado está en el HISTORIAL', () => {
    /*
      La comprobación que justifica reescribir el historial. Sin ella, sacar un
      archivo de la punta se lee como «resuelto» y quien clone se lleva igual
      todo lo que estuvo alguna vez versionado.
    */
    const fugas: string[] = [];

    /*
      Ninguna ref sostiene commits que las ramas no tengan.

      Va primera porque es la que se pasa por alto. Una purga reescribe las
      ramas y deja intactas las refs de seguimiento remoto y las que otras
      herramientas dejan por su cuenta —Codex guarda checkpoints en
      `refs/codex/`—, y cada una mantiene viva una copia entera del historial
      anterior. `git clone` no se las lleva, así que es fácil declarar victoria:
      lo que sí se las lleva es `git push --mirror`, y mientras existan la purga
      está incompleta en el disco de quien la corrió.

      Pasó exactamente eso acá, dos veces: la prueba quedó en verde justo
      después de purgar y se puso roja más tarde, con 2538 blobs, porque el
      autofetch del editor volvió a traer del servidor el historial que se
      acababa de purgar. Se cortó reescribiendo también el servidor.

      El invariante NO es «solo refs en heads y tags» —las de seguimiento remoto
      son normales y apuntan a lo mismo que la rama—. Es este: `--all` menos
      `--branches` tiene que dar vacío. Una ref que apunta dentro de la historia
      de una rama no agrega nada; una que sostiene commits propios, sí.
    */
    const colgados = git('rev-list', '--all', '--not', '--branches').split('\n').filter(Boolean);
    if (colgados.length > 0) {
      const refs = git('for-each-ref', '--format=%(refname)')
        .split('\n')
        .filter((r) => r && !r.startsWith('refs/heads/'));
      fugas.push(
        `${colgados.length} commits viven en refs que no son ramas. Candidatas:\n` +
          `  ${refs.join('\n  ')}\n` +
          '  (borralas con `git update-ref -d <ref>` y después `git gc --prune=now`)'
      );
    }

    // `--all` de `git grep` recorre las refs, no los commits: se le pasan los
    // commits uno por uno. Y se calculan acá, no con `$(...)`, porque
    // `execFileSync` no abre una shell y la substitución llegaría literal.
    const commits = git('rev-list', '--all').split('\n').filter(Boolean);
    expect(commits.length, 'no hay commits que revisar').toBeGreaterThan(300);

    const enElHistorial = (buscados: string[]) => {
      try {
        return git('grep', '-IlF', ...buscados.flatMap((t) => ['-e', t]), ...commits).trim();
      } catch {
        // `git grep` sale con 1 cuando no encuentra nada.
        return '';
      }
    };

    // Primero todos juntos, en una sola pasada: recorrer los commits una vez por
    // término crece con la lista y agotaba el tiempo de la prueba. Solo si algo
    // aparece se busca cuál.
    if (PURGADOS.length > 0 && enElHistorial(PURGADOS)) {
      for (const termino of PURGADOS) {
        const salida = enElHistorial([termino]);
        if (salida) {
          fugas.push(`«${termino}» aparece en ${salida.split('\n').length} blobs del historial`);
        }
      }
    }

    /*
      Y los MENSAJES, que son otra superficie: `git grep` recorre árboles y no
      los ve, y `--replace-text` tampoco los reescribe —eso es
      `--replace-message`, una bandera aparte—. Medido antes de purgar: 11
      líneas de mensajes nombran la casa. Sin esta comprobación la purga las
      dejaba pasar y la prueba lo festejaba.
    */
    const mensajes = git('log', '--all', '--format=%B');
    for (const termino of PURGADOS) {
      if (mensajes.includes(termino)) fugas.push(`«${termino}» aparece en un mensaje de commit`);
    }

    // Los ficheros binarios no los ve `git grep -I`: las imágenes se comprueban
    // por ruta, que es como estaban.
    // `--no-renames`: sin él, un archivo movido a una ruta interna figura como
    // renombrado y no como añadido.
    const rutas = git('log', '--all', '--no-renames', '--pretty=format:', '--name-only', '--diff-filter=A')
      .split('\n')
      .filter((r) => r && esInterno(r));
    if (rutas.length > 0) {
      fugas.push(`${rutas.length} rutas internas siguen en el historial, p. ej. ${rutas[0]}`);
    }

    expect(fugas, `el historial no está limpio:\n${fugas.join('\n')}`).toEqual([]);
    // Recorre el historial entero: con una fuga, además, una pasada por término.
  }, 120_000);

  it('tiene LICENSE y lo declara en `package.json`', () => {
    expect(existsSync(join(RAIZ, 'LICENSE')), 'falta LICENSE en la raíz').toBe(true);

    const licencia = readFileSync(join(RAIZ, 'LICENSE'), 'utf8');
    expect(licencia, 'LICENSE no parece la AGPL').toContain('GNU AFFERO GENERAL PUBLIC LICENSE');

    const paquete = JSON.parse(readFileSync(join(RAIZ, 'package.json'), 'utf8'));
    expect(paquete.license).toBe('AGPL-3.0-only');
  });
});
