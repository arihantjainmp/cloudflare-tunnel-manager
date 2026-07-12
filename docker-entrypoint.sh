#!/bin/sh
set -e

# If the user mounted extra CA certificates (e.g. a corporate/Zero-Trust root
# CA that does TLS inspection) into /usr/local/share/ca-certificates, fold them
# into the system trust bundle so cloudflared and Node trust them.
if ls /usr/local/share/ca-certificates/*.crt >/dev/null 2>&1; then
  echo "Updating CA certificates with mounted custom roots..."
  update-ca-certificates >/dev/null 2>&1 || true
fi

exec "$@"
