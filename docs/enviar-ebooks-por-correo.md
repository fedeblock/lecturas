# Enviar ebooks por correo

Español · [English](enviar-ebooks-por-correo.en.md)

En la ficha de una obra, el botón «Enviar por email» de un ejemplar digital
permite elegir un formato disponible y una dirección de destino. Requiere una
sesión activa. El servidor vuelve a validar la dirección y el ejemplar, busca
el archivo en los metadatos actuales de Calibre y adjunta sus bytes mediante
Nodemailer y SMTP. La biblioteca sigue montada en solo lectura.

## Configuración

Define estas variables en `.env`; Docker Compose las pasa al servicio `web`:

| Variable | Valor |
| --- | --- |
| `SMTP_HOST` | Servidor del proveedor; para Brevo, `smtp-relay.brevo.com` |
| `SMTP_PORT` | `587` por defecto |
| `SMTP_USER` | Usuario SMTP del proveedor |
| `SMTP_PASS` | Contraseña o clave SMTP |
| `SMTP_FROM` | Remitente; si falta, está vacío o contiene espacios, usa `SMTP_USER` |
| `SMTP_TLS_SERVERNAME` | Nombre del certificado cuando el destino TCP es una IP o un túnel |
| `SMTP_REQUIRE_TLS` | `true` por defecto; `false` solo para SMTP local de pruebas sin TLS |
| `SMTP_SECURE` | `false` para STARTTLS en 587; `true` para TLS implícito en 465 |

Con Brevo, `SMTP_PASS` debe ser una **clave SMTP**, distinta de una clave de API.
Usa como `SMTP_FROM` un remitente autorizado en tu cuenta: el usuario SMTP puede
ser una dirección técnica. Consulta la
[configuración SMTP oficial de Brevo](https://help.brevo.com/hc/en-us/articles/7924908994450-Send-transactional-emails-using-Brevo-SMTP)
y la [guía de integración](https://developers.brevo.com/docs/smtp-integration).
No hay credenciales reales en el repositorio.

Después de cambiar `.env`, reconstruye y recrea `web`. Si está activo el túnel,
recrea también el auxiliar para que comparta el espacio de red de la nueva web:

```bash
docker compose build web smtp-tunnel
docker compose up -d --no-deps --force-recreate web smtp-tunnel
```

Sin el túnel, ejecuta esos comandos únicamente para `web`. Un simple reinicio
conserva el entorno con el que se creó el contenedor.
`CALIBRE_LIBRARY_PATH` también debe estar configurada; Compose la fija en `/books`.
Una ruta ausente nunca se interpreta como el directorio de trabajo.

Si el proveedor solo acepta IPs autorizadas y la tuya cambia, el archivo
`docker-compose.smtp.yml` añade un túnel SSH hacia un servidor con IP fija. Se
activa con `COMPOSE_FILE` y se configura con las variables `SMTP_TUNNEL_*` de
[`.env.example`](../.env.example). En el servidor remoto, la entrada de
`authorized_keys` fija el destino:

```text
restrict,command="/usr/bin/nc -w 600 smtp.ejemplo.com 587" <clave pública>
```

El túnel escucha en `127.0.0.1:1587`, así que la aplicación usa
`SMTP_HOST=127.0.0.1`, `SMTP_PORT=1587` y, en `SMTP_TLS_SERVERNAME`, el nombre
del proveedor para validar su certificado.

## Resultados y errores

Un envío aceptado por el servidor SMTP muestra la confirmación en la ficha.
No garantiza la entrega al buzón: esa comprobación corresponde al proveedor y
al destinatario. Sin sesión devuelve 401; los datos inválidos devuelven 400;
un ejemplar no digital, un formato ausente o un archivo inexistente, 404.
La falta de configuración, una biblioteca inaccesible o un fallo SMTP devuelven
un error controlado 500, sin exponer credenciales ni la respuesta del proveedor.

La descarga del ebook usa su ruta existente y no depende de SMTP.

## Pruebas reproducibles

Con las bases de pruebas dedicadas de `.env.example` disponibles:

```bash
npm run i18n:compilar
npm run check
npm test
npx vitest run tests/unidad/correo.test.ts tests/unidad/enviar-email-accion.test.ts tests/integracion/correo-smtp.test.ts
npm run test:e2e
```

`enviar-email-accion.test.ts` usa una biblioteca SQLite y archivos temporales
reales; sustituye la consulta de catálogo y el transporte para comprobar las
validaciones y los fallos de la acción. `correo.test.ts` verifica la configuración
de Nodemailer. `correo-smtp.test.ts` abre un SMTP local en un puerto efímero:
Nodemailer se conecta realmente: se verifican los bytes del adjunto MIME, un
rechazo 550 y la negativa a autenticar sin STARTTLS cuando se exige TLS. Ninguna
de estas pruebas contacta a Brevo ni envía correo externo.
