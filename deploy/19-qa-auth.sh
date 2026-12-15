#!/bin/sh
set -eu

if [ -z "${QA_BASIC_AUTH_B64:-}" ]; then
  echo "QA_BASIC_AUTH_B64 es obligatoria para proteger el acceso a QA" >&2
  exit 1
fi

printf '%s' "$QA_BASIC_AUTH_B64" | base64 -d > /etc/nginx/qa.htpasswd
if [ ! -s /etc/nginx/qa.htpasswd ]; then
  echo "No se pudo preparar la contraseña de acceso a QA" >&2
  exit 1
fi
