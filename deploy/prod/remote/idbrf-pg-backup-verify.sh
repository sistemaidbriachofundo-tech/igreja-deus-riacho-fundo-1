#!/usr/bin/env bash
# Helper remoto instalado UMA VEZ na VPS pelo operador Hostinger (não roda no CI).
# Faz pg_dump com credencial local da VPS, restaura em banco isolado de ensaio,
# grava recibo (SHA + janela) e DESTROI o banco de ensaio.
# NUNCA restaura o dump em cima da base de produção.
set -euo pipefail

SOURCE_SHA=""
STAMP=""
RECEIPT=""
DUMP_DIR="${IDBRF_BACKUP_DIR:-/var/backups/idbrf}"
ENV_FILE="${IDBRF_DB_ENV_FILE:-/opt/idbrf/shared/db.env}"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --source-sha) SOURCE_SHA="${2:-}"; shift 2 ;;
    --stamp) STAMP="${2:-}"; shift 2 ;;
    --receipt) RECEIPT="${2:-}"; shift 2 ;;
    *) echo "arg desconhecido: $1" >&2; exit 2 ;;
  esac
done

[[ -n "$SOURCE_SHA" && -n "$STAMP" && -n "$RECEIPT" ]] || {
  echo "uso: $0 --source-sha SHA --stamp STAMP --receipt PATH" >&2
  exit 2
}
[[ "$SOURCE_SHA" =~ ^[a-f0-9]{40}$ ]] || { echo "SHA inválido" >&2; exit 2; }
[[ -f "$ENV_FILE" ]] || { echo "env local ausente: $ENV_FILE" >&2; exit 2; }
# shellcheck disable=SC1090
source "$ENV_FILE"
[[ -n "${PRODUCTION_DATABASE_URL:-}" ]] || { echo "PRODUCTION_DATABASE_URL ausente no env local" >&2; exit 2; }

mkdir -p "$DUMP_DIR"
DUMP_FILE="$DUMP_DIR/idbrf-prod-${STAMP}.dump"
ISOLATED_DB="idbrf_cd_restore_${STAMP//[^a-zA-Z0-9]/_}"
ISOLATED_DB="${ISOLATED_DB:0:63}"

pg_dump --format=custom --no-owner --no-acl --file="$DUMP_FILE" "$PRODUCTION_DATABASE_URL"
test -s "$DUMP_FILE"
DUMP_SHA="$(sha256sum "$DUMP_FILE" | awk '{print $1}')"

# Banco de ensaio isolado (não é produção).
dropdb --if-exists "$ISOLATED_DB" || true
createdb "$ISOLATED_DB"
pg_restore --no-owner --no-acl --dbname="$ISOLATED_DB" "$DUMP_FILE"
TABLE_COUNT="$(psql -d "$ISOLATED_DB" -Atc "SELECT count(*) FROM information_schema.tables WHERE table_schema='public'")"
[[ "$TABLE_COUNT" -gt 0 ]] || { echo "restore isolado sem tabelas" >&2; exit 1; }
dropdb "$ISOLATED_DB"

umask 077
printf '%s\n' "{
  \"kind\": \"postgres-backup-verify\",
  \"sourceSha\": \"$SOURCE_SHA\",
  \"stamp\": \"$STAMP\",
  \"dumpSha256\": \"$DUMP_SHA\",
  \"dumpPath\": \"$DUMP_FILE\",
  \"isolatedRestoreOk\": true,
  \"isolatedDbDropped\": true,
  \"restoredOntoProduction\": false,
  \"tableCountSample\": $TABLE_COUNT,
  \"window\": \"pre-promote\"
}" > "$RECEIPT"
test -s "$RECEIPT"
echo "recibo ok: $RECEIPT"
