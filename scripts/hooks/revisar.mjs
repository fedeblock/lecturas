/*
  Lo que comparten `pre-commit` y `commit-msg`: que nada privado llegue a un
  commit. Se revisa acá y no solo en `pre-push` porque lo que entra en un commit
  queda en el historial: descubrirlo semanas después, al publicar, obliga a
  reescribirlo.
*/
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

const LISTA = 'docs/terminos-privados.local.json';
const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

const rechazar = (motivos) => {
  process.stderr.write(`commit rechazado:\n${motivos.map((m) => `  - ${m}`).join('\n')}\n`);
  process.exit(1);
};

if (!existsSync(LISTA)) rechazar([`falta ${LISTA}; sin la lista no se puede revisar nada`]);
const { historial = [], arbol = [] } = JSON.parse(readFileSync(LISTA, 'utf8'));
const terminos = [...historial, ...arbol];
const enTexto = (texto) => terminos.filter((t) => texto.includes(t));

const motivos = [];
const [momento, ficheroMensaje] = process.argv.slice(2);

if (momento === 'commit-msg') {
  // Lo que git va a descartar —comentarios y el diff de `commit -v`— no cuenta.
  const mensaje = readFileSync(ficheroMensaje, 'utf8')
    .split(/^# -+ >8 -+$/m)[0]
    .split('\n')
    .filter((l) => !l.startsWith('#'))
    .join('\n');
  for (const t of enTexto(mensaje)) motivos.push(`«${t}» está en el mensaje`);
} else {
  const preparados = git('diff', '--cached', '--name-only', '-z', '--diff-filter=ACMR')
    .split('\0')
    .filter(Boolean);

  // Un archivo ignorado solo llega acá forzado con `git add -f`.
  if (preparados.length > 0) {
    const r = spawnSync('git', ['check-ignore', '--no-index', '--stdin', '-z'], {
      input: preparados.join('\0'),
      encoding: 'utf8'
    });
    for (const ruta of r.stdout.split('\0').filter(Boolean)) {
      motivos.push(`${ruta} está ignorado y no debe versionarse`);
    }
  }

  // Se lee lo preparado y no el disco: es lo que va a entrar en el commit.
  for (const ruta of preparados) {
    const contenido = git('show', `:${ruta}`);
    for (const t of enTexto(`${ruta}\n${contenido}`)) motivos.push(`«${t}» está en ${ruta}`);
  }

  for (const quien of ['GIT_AUTHOR_IDENT', 'GIT_COMMITTER_IDENT']) {
    for (const t of enTexto(git('var', quien))) motivos.push(`«${t}» está en el autor del commit`);
  }
}

if (motivos.length > 0) rechazar([...new Set(motivos)]);
