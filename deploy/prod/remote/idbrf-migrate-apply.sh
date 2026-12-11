#!/usr/bin/env bash
# Helper remoto: aplica pacote de migrations transportado pelo CD.
# Usa credencial local da VPS. Nunca imprime a connection string.
set -euo pipefail

BUNDLE_DIR=""
SOURCE_SHA=""
MANIFEST_SHA=""
ENV_FILE="${IDBRF_DB_ENV_FILE:-/opt/idbrf/shared/db.env}"
REPO_SCHEMA_HINT="${IDBRF_PRISMA_SCHEMA:-/opt/idbrf/shared/prisma/schema.prisma}"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --bundle-dir) BUNDLE_DIR="${2:-}"; shift 2 ;;
    --source-sha) SOURCE_SHA="${2:-}"; shift 2 ;;
    --manifest-sha) MANIFEST_SHA="${2:-}"; shift 2 ;;
    *) echo "arg desconhecido: $1" >&2; exit 2 ;;
  esac
done

[[ -n "$BUNDLE_DIR" && -n "$SOURCE_SHA" && -n "$MANIFEST_SHA" ]] || {
  echo "uso: $0 --bundle-dir DIR --source-sha SHA --manifest-sha DIGEST" >&2
  exit 2
}
[[ -f "$BUNDLE_DIR/manifest.json" ]] || { echo "manifest.json ausente" >&2; exit 2; }
echo "$MANIFEST_SHA  $BUNDLE_DIR/manifest.json" | sha256sum -c -
# shellcheck disable=SC1090
source "$ENV_FILE"
[[ -n "${PRODUCTION_DATABASE_URL:-}" ]] || { echo "PRODUCTION_DATABASE_URL ausente" >&2; exit 2; }

python3 - <<PY
import json,sys
m=json.load(open("$BUNDLE_DIR/manifest.json"))
assert m.get("sourceSha")=="$SOURCE_SHA"
assert m.get("migrationsRequired") is True
PY

export DATABASE_URL="$PRODUCTION_DATABASE_URL"
WORK="$(mktemp -d /tmp/idbrf-migrate-XXXXXX)"
cleanup() { rm -rf "$WORK"; }
trap cleanup EXIT

mkdir -p "$WORK/prisma"
cp -a "$BUNDLE_DIR/prisma" "$WORK/prisma/migrations"
if [[ -f "$REPO_SCHEMA_HINT" ]]; then
  cp -a "$REPO_SCHEMA_HINT" "$WORK/prisma/schema.prisma"
else
  echo "schema.prisma local ausente em $REPO_SCHEMA_HINT" >&2
  exit 1
fi

npx --yes prisma@6 migrate deploy --schema "$WORK/prisma/schema.prisma"

if [[ -d "$BUNDLE_DIR/additive" ]]; then
  shopt -s nullglob
  for sql in "$BUNDLE_DIR/additive"/prod-*.sql; do
    echo "aplicando aditivo: $(basename "$sql")"
    psql "$PRODUCTION_DATABASE_URL" -v ON_ERROR_STOP=1 --single-transaction -f "$sql"
  done
fi

echo "migrations aplicadas para $SOURCE_SHA"
