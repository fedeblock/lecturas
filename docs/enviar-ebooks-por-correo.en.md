# Emailing ebooks

[Español](enviar-ebooks-por-correo.md) · English

On a work's page, the "Email it" button of a digital copy lets you choose an
available format and a destination address. It requires an active session. The
server validates the address and the copy again, looks the file up in Calibre's
current metadata and attaches its bytes through Nodemailer and SMTP. The library
stays mounted read-only.

## Configuration

Define these variables in `.env`; Docker Compose passes them to the `web` service:

| Variable | Value |
| --- | --- |
| `SMTP_HOST` | The provider's server; for Brevo, `smtp-relay.brevo.com` |
| `SMTP_PORT` | `587` by default |
| `SMTP_USER` | The provider's SMTP user |
| `SMTP_PASS` | SMTP password or key |
| `SMTP_FROM` | Sender; if missing, empty or containing spaces, `SMTP_USER` is used |
| `SMTP_TLS_SERVERNAME` | Certificate name when the TCP destination is an IP or a tunnel |
| `SMTP_REQUIRE_TLS` | `true` by default; `false` only for a local test SMTP without TLS |
| `SMTP_SECURE` | `false` for STARTTLS on 587; `true` for implicit TLS on 465 |

With Brevo, `SMTP_PASS` must be an **SMTP key**, which is different from an API
key. Use a sender authorised in your account as `SMTP_FROM`: the SMTP user may be
a technical address. See Brevo's
[official SMTP setup](https://help.brevo.com/hc/en-us/articles/7924908994450-Send-transactional-emails-using-Brevo-SMTP)
and [integration guide](https://developers.brevo.com/docs/smtp-integration).
There are no real credentials in the repository.

After changing `.env`, rebuild and recreate `web`. If the tunnel is active,
recreate the helper too so that it shares the new web container's network
namespace:

```bash
docker compose build web smtp-tunnel
docker compose up -d --no-deps --force-recreate web smtp-tunnel
```

Without the tunnel, run those commands for `web` only. A plain restart keeps the
environment the container was created with. `CALIBRE_LIBRARY_PATH` must also be
set; Compose fixes it to `/books`. A missing path is never read as the working
directory.

If your provider only accepts allow-listed IPs and yours changes, the file
`docker-compose.smtp.yml` adds an SSH tunnel to a server with a fixed IP. It is
enabled with `COMPOSE_FILE` and configured with the `SMTP_TUNNEL_*` variables in
[`.env.example`](../.env.example). On the remote server, the `authorized_keys`
entry pins the destination:

```text
restrict,command="/usr/bin/nc -w 600 smtp.ejemplo.com 587" <public key>
```

The tunnel listens on `127.0.0.1:1587`, so the app uses `SMTP_HOST=127.0.0.1`,
`SMTP_PORT=1587` and, in `SMTP_TLS_SERVERNAME`, the provider's name so that its
certificate can be validated.

## Results and errors

A message accepted by the SMTP server shows a confirmation on the page. It does
not guarantee delivery to the mailbox: that is up to the provider and the
recipient. Without a session it returns 401; invalid data returns 400; a
non-digital copy, a missing format or a nonexistent file, 404. Missing
configuration, an unreachable library or an SMTP failure return a controlled 500
error, without exposing credentials or the provider's response.

Downloading the ebook uses its existing route and does not depend on SMTP.

## Reproducible tests

With the dedicated test databases of `.env.example` available:

```bash
npm run i18n:compilar
npm run check
npm test
npx vitest run tests/unidad/correo.test.ts tests/unidad/enviar-email-accion.test.ts tests/integracion/correo-smtp.test.ts
npm run test:e2e
```

`enviar-email-accion.test.ts` uses a real SQLite library and temporary files; it
replaces the catalogue query and the transport to check the action's validations
and failures. `correo.test.ts` verifies the Nodemailer configuration.
`correo-smtp.test.ts` opens a local SMTP on an ephemeral port: Nodemailer really
connects, and the bytes of the MIME attachment, a 550 rejection and the refusal
to authenticate without STARTTLS when TLS is required are verified. None of these
tests contacts Brevo or sends external email.

Closing the evaluation added a browser test with local SMTP capture, comparison
of the attachment and a check that downloading still works. The original model
results and that evidence are kept outside this repository, in
`../cierre-implementacion-20261125/` and the historical folders of each round.
Real delivery was later checked with two messages received in Gmail, one with a
sample EPUB attached, at the user's express request.

## Closing validation

On 25 November 2026: `npm run check` with no errors or warnings, `npm test` with
1156 passing tests and 151 passing browser tests, including the check of the
send, the attachment, the failures and the download. Two historical isolation
problems in the E2E tests were fixed without changing their assertions.

The external test was also done on 25 November: two messages sent by the deployed
email feature, one plain text and another with an EPUB generated for the test.
Brevo accepted both with a 250 response and Gmail confirmed both in the inbox,
without a SPAM label. The attachment appeared as application/epub+zip with 1545
bytes. This confirms reception in that mailbox; sending to a Kindle needs its own
test.
