#!/bin/sh
# El comando permitido lo fija authorized_keys en el servidor remoto, no este cliente.
exec ssh -T -F /dev/null \
  -i /run/ssh/id_ed25519 \
  -o BatchMode=yes \
  -o IdentitiesOnly=yes \
  -o UserKnownHostsFile=/run/ssh/known_hosts \
  -o StrictHostKeyChecking=yes \
  -o UpdateHostKeys=no \
  -o ServerAliveInterval=30 \
  -o ServerAliveCountMax=3 \
  -o ConnectTimeout=15 \
  "${SMTP_TUNNEL_USER:?Definir SMTP_TUNNEL_USER}@${SMTP_TUNNEL_HOST:?Definir SMTP_TUNNEL_HOST}"
