# BlockReads

[Español](README.md) · English · **[Documentation and user guide](https://fedeblock.github.io/lecturas/en/)**

A home library catalogue: the ebooks already in Calibre and the paper books that
are not written down anywhere. It knows where each copy is, who has borrowed it,
who has read it and what they thought of it.

It runs on a home server, behind sign-in. Nothing is public.

**It is designed for a local or private network** (a VPN such as WireGuard or
Tailscale). Do not expose it directly to the internet.

![Home: what you are reading and what was recommended to you](docs/capturas/inicio.jpg)

![Browse: the facets and the tag index](docs/capturas/explorar.jpg)

![A book's page, with its ebook, its paper copy and a review](docs/capturas/ficha.jpg)

## Documentation

**<https://fedeblock.github.io/lecturas/en/>** has the user guide, with
screenshots of every step, and the installation page, in English and Spanish.
They are static pages and their source is in [`web/`](web/).

## Requirements

- **Docker** and Docker Compose v2.28+.
- **A Calibre library** mounted read-only. The app never writes to it: it copies
  `metadata.db` to a temporary file and opens the copy, because Calibre-Web writes
  to the original and reading it live can capture a half-written state.
- **Postgres 16+** with `pg_trgm`, `unaccent` and `vector`. `docker-compose.yml`
  starts one with all three.

Ebooks are added by syncing with Calibre. Paper books are added by scanning the
barcode with a phone camera, importing a Goodreads or StoryGraph CSV, or by hand.

## Getting started

```bash
cp .env.example .env    # fill in POSTGRES_PASSWORD, ORIGIN and CALIBRE_HOST_PATH
docker compose up -d
docker compose exec web node --experimental-strip-types scripts/aplicar-migraciones.ts
docker compose exec web node --experimental-strip-types scripts/crear-admin.ts \
  <name> <email> <password>
```

Open the address you set in `ORIGIN`; the app listens on port 3000. In
**Admin → Sync and maintain**, **Sync now** adds your ebooks. The first run takes
a while: several minutes on a catalogue of two thousand books. Repeat it when you
add books to Calibre.

Passwords need at least 8 characters. There is no open sign-up: an administrator
creates accounts. With email configured (`SMTP_*`), you can leave the password
empty when creating one: the person receives a link and chooses it.

The remaining variables (volumes, email, enrichment) are explained, in Spanish, in
[`.env.example`](.env.example).

Emailing ebooks is configured through SMTP; see
[`docs/enviar-ebooks-por-correo.en.md`](docs/enviar-ebooks-por-correo.en.md).

## Development

```bash
cp .env.example .env    # section 2; the example values work
npm install
npm run db:up           # development Postgres, in Docker
npm run db:migrate
npm run dev

npx playwright install chromium    # once: the browser for tests
npm test                # unit and integration
npm run test:e2e        # end to end, needs a build
npm run check           # svelte-check
```

### From a commit to production

```bash
npm run aceptacion             # local install with sample data, on :3999
npm run aceptacion -- aprobar  # you reviewed it and it is fine
npm run publicar -- v1.0.0     # tests, tag, push and deploy that commit
```

Acceptance runs the commit, not your uncommitted edits, and its email never leaves
your machine. Its seed data is local and not versioned: put a `base.sql.gz` dump
and a Calibre `biblioteca/` folder in `.datos/aceptacion/semilla/`. `publicar`
refuses if the commit is not the approved one.

Only published versions reach GitHub, and pushing `main` publishes the
documentation in [`web/`](web/) to GitHub Pages (with a public repository and
Pages set to "GitHub Actions").

Before rebuilding, each deploy backs up the database, list images and avatars on
the server (`scripts/respaldar.sh`, into `~/respaldos-lecturas`) and keeps only
that latest copy. For a daily copy as well, of which seven are kept, add to the
server's `crontab`:

```cron
15 3 * * * cd $HOME/lecturas && bash scripts/respaldar.sh --etiqueta diario
```

To keep private data out of the repository, `git config core.hooksPath
scripts/hooks` checks every commit and every `git push`. It needs the local,
unversioned list `docs/terminos-privados.local.json`, shaped like
`{ "historial": ["my-domain.com", "…"], "arbol": [] }`.

## Defining decisions

- **The catalogue derives from Calibre, read-only.** There is no second copy of
  the truth: the sync compares fingerprints and skips what has not changed. On a
  catalogue of 2064 books, the second run takes 6 seconds and skips 1854.
- **A book is three different things**, and the difference matters on every
  screen: see the glossary below.
- **The whole app lives behind sign-in.** Only `/entrar` is public, which is why
  the language is not part of the URL: there is nothing to share with outsiders.
- **Spanish is the source language.** English is the translation, and errors that
  go to the log are in English even when the screen speaks Spanish.

## Glossary

The code is in Spanish. These five words are needed to read it; the first three
are easy to confuse and are different things:

| Spanish | English | What it is |
|---|---|---|
| obra | work | The book as an idea, with its editions |
| edición | edition | A specific publication of a work |
| ejemplar | copy | The thing you own: paper on a shelf, or a file |
| localización | place | The house, the office: where a group of shelves and accounts lives |
| sitio | shelf | The actual shelf inside a place |

And the rest: *lectura* (read) is one pass of someone through a book, *préstamo*
(loan), *lista* (list), *reseña* (review), *nota* (note), *marca* (bookmark) are
the reader's, and *etiqueta* (tag) are Calibre's.

## Contributing

**Code, comments and commit messages are in Spanish**, and stay that way. The
interface uses **neutral Spanish with «tú»**, no regionalisms, and English.

The one surprise: **a new message is written first in `messages/es.json` and then
in `en.json`.** It is not a preference: `baseLocale` is `es`, and
`tests/unidad/mensajes-completos.test.ts` fails on any key missing in one language
or left unused.

Comments explain **why**, not what. A comment that repeats the line below is
unnecessary; one that says what was measured, what was tried before or what breaks
if it changes, stays.

## License

[AGPL-3.0](LICENSE). Whoever deploys a modified version as a service must publish
their code.
