#!/usr/bin/env bash
# Helper remoto instalado UMA VEZ na VPS pelo operador Hostinger (não roda no CI).
# pg_dump com a credencial local da VPS, restaura num banco isolado no mesmo servidor,
# grava recibo (SHA + stamp da janela) e destrói o banco de ensaio.
# Nunca imprime a URL e nunca restaura o dump em cima da base de produção.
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

[[ "$SOURCE_SHA" =~ ^[a-f0-9]{40}$ ]] || { echo "SHA inválido" >&2; exit 2; }
[[ "$STAMP" =~ ^[A-Za-z0-9._-]{1,80}$ ]] || { echo "stamp inválido" >&2; exit 2; }
[[ -n "$RECEIPT" ]] || { echo "recibo ausente" >&2; exit 2; }
[[ -f "$ENV_FILE" ]] || { echo "env local ausente" >&2; exit 2; }
# shellcheck disable=SC1090
source "$ENV_FILE"
[[ -n "${PRODUCTION_DATABASE_URL:-}" ]] || { echo "PRODUCTION_DATABASE_URL ausente no env local" >&2; exit 2; }

export SOURCE_SHA STAMP RECEIPT DUMP_DIR PRODUCTION_DATABASE_URL
python3 - <<'PY'
import hashlib, json, os, subprocess
from urllib.parse import unquote, urlparse

url = os.environ["PRODUCTION_DATABASE_URL"]
parsed = urlparse(url)
prod_db = unquote((parsed.path or "").lstrip("/").split("?", 1)[0])
if not prod_db or not all(ch.isalnum() or ch == "_" for ch in prod_db):
    raise SystemExit("nome do banco de produção recusado")
stamp = os.environ["STAMP"]
safe = "".join(ch if ch.isalnum() else "_" for ch in stamp)[:40]
isolated = f"idbrf_cd_restore_{safe}"[:63]
if isolated == prod_db:
    raise SystemExit("banco isolado coincidiria com produção")

env = os.environ.copy()
env["PGHOST"] = parsed.hostname or "127.0.0.1"
env["PGPORT"] = str(parsed.port or 5432)
env["PGUSER"] = unquote(parsed.username or "")
if parsed.password is not None:
    env["PGPASSWORD"] = unquote(parsed.password)
env.pop("PRODUCTION_DATABASE_URL", None)

dump_dir = os.environ.get("DUMP_DIR") or "/var/backups/idbrf"
os.makedirs(dump_dir, mode=0o700, exist_ok=True)
dump = os.path.join(dump_dir, f"idbrf-prod-{safe}.dump")

def run(args, database):
    local = env.copy()
    local["PGDATABASE"] = database
    subprocess.check_call(args, env=local)

run(["pg_dump", "--format=custom", "--no-owner", "--no-acl", "--file", dump, "--dbname", prod_db], prod_db)
if not os.path.isfile(dump) or os.path.getsize(dump) == 0:
    raise SystemExit("dump vazio")

def psql(database, sql):
    run(["psql", "-d", database, "-v", "ON_ERROR_STOP=1", "-c", sql], database)

psql("postgres", f'DROP DATABASE IF EXISTS "{isolated}"')
psql("postgres", f'CREATE DATABASE "{isolated}"')
try:
    run(["pg_restore", "--no-owner", "--no-acl", "--dbname", isolated, dump], isolated)
    count_raw = subprocess.check_output(
        ["psql", "-d", isolated, "-At", "-c", "SELECT count(*) FROM information_schema.tables WHERE table_schema='public'"],
        env={**env, "PGDATABASE": isolated},
    ).decode().strip()
    if not count_raw.isdigit() or int(count_raw) <= 0:
        raise SystemExit("restore isolado sem tabelas")
    table_count = int(count_raw)
finally:
    psql("postgres", f'DROP DATABASE IF EXISTS "{isolated}"')

digest = hashlib.sha256(open(dump, "rb").read()).hexdigest()
receipt = {
    "kind": "postgres-backup-verify",
    "sourceSha": os.environ["SOURCE_SHA"],
    "stamp": stamp,
    "window": stamp,
    "dumpSha256": digest,
    "isolatedRestoreOk": True,
    "isolatedDbDropped": True,
    "restoredOntoProduction": False,
    "isolatedDb": isolated,
    "tableCountSample": table_count,
}
os.umask(0o077)
with open(os.environ["RECEIPT"], "w", encoding="utf-8") as handle:
    handle.write(json.dumps(receipt) + "\n")
print("recibo ok")
PY
