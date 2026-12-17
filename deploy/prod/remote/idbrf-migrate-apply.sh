#!/usr/bin/env bash
# Helper remoto: aplica o pacote de migrations transportado pelo CD.
# Confere o hash do manifesto, do schema, do apply.sql e de cada SQL aditivo
# antes de qualquer escrita. Credencial só no env local da VPS.
set -euo pipefail

BUNDLE_DIR=""
SOURCE_SHA=""
MANIFEST_SHA=""
ENV_FILE="${IDBRF_DB_ENV_FILE:-/opt/idbrf/shared/db.env}"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --bundle-dir) BUNDLE_DIR="${2:-}"; shift 2 ;;
    --source-sha) SOURCE_SHA="${2:-}"; shift 2 ;;
    --manifest-sha) MANIFEST_SHA="${2:-}"; shift 2 ;;
    *) echo "arg desconhecido: $1" >&2; exit 2 ;;
  esac
done

[[ -n "$BUNDLE_DIR" && "$SOURCE_SHA" =~ ^[a-f0-9]{40}$ && "$MANIFEST_SHA" =~ ^[a-f0-9]{64}$ ]] || {
  echo "uso: $0 --bundle-dir DIR --source-sha SHA --manifest-sha DIGEST" >&2
  exit 2
}
[[ -f "$BUNDLE_DIR/manifest.json" && -f "$BUNDLE_DIR/apply.sql" && -f "$BUNDLE_DIR/schema.prisma" ]] || {
  echo "pacote incompleto" >&2
  exit 2
}
echo "$MANIFEST_SHA  $BUNDLE_DIR/manifest.json" | sha256sum -c -
# shellcheck disable=SC1090
source "$ENV_FILE"
[[ -n "${PRODUCTION_DATABASE_URL:-}" ]] || { echo "PRODUCTION_DATABASE_URL ausente" >&2; exit 2; }

WORK="$(mktemp -d /tmp/idbrf-migrate-XXXXXX)"
cleanup() { rm -rf "$WORK"; }
trap cleanup EXIT

export BUNDLE_DIR SOURCE_SHA WORK
python3 - <<'PY'
import json, os
bundle = os.environ["BUNDLE_DIR"]
manifest = json.load(open(os.path.join(bundle, "manifest.json"), encoding="utf-8"))
if manifest.get("sourceSha") != os.environ["SOURCE_SHA"]:
    raise SystemExit("sourceSha do manifesto diverge")
if manifest.get("migrationsRequired") is not True:
    raise SystemExit("migrationsRequired ausente")
lines = []
def add(digest, path):
    if not isinstance(digest, str) or len(digest) != 64:
        raise SystemExit(f"hash ausente: {path}")
    lines.append(f"{digest}  {path}")
add(manifest.get("applySqlSha256"), os.path.join(bundle, "apply.sql"))
add(manifest.get("schemaSha256"), os.path.join(bundle, "schema.prisma"))
for item in manifest.get("prisma", {}).get("files", []):
    rel = item.get("path", "")
    if not rel or rel.startswith("/") or ".." in rel.split("/"):
        raise SystemExit("caminho Prisma recusado")
    add(item.get("sha256"), os.path.join(bundle, "prisma", rel))
for item in manifest.get("additive", []):
    name = item.get("name", "")
    if "/" in name or name.startswith("."):
        raise SystemExit("nome de SQL aditivo recusado")
    add(item.get("sha256"), os.path.join(bundle, "additive", name))
open(os.path.join(os.environ["WORK"], "sums.txt"), "w", encoding="utf-8").write("\n".join(lines) + "\n")
PY
sha256sum -c "$WORK/sums.txt"

mkdir -p "$WORK/prisma"
cp -a "$BUNDLE_DIR/schema.prisma" "$WORK/prisma/schema.prisma"
cp -a "$BUNDLE_DIR/prisma" "$WORK/prisma/migrations"
export DATABASE_URL="$PRODUCTION_DATABASE_URL"
npx --yes prisma@6 migrate deploy --schema "$WORK/prisma/schema.prisma"

if [[ -d "$BUNDLE_DIR/additive" ]]; then
  shopt -s nullglob
  for sql in "$BUNDLE_DIR/additive"/prod-*.sql; do
    echo "aplicando aditivo: $(basename "$sql")"
    psql "$PRODUCTION_DATABASE_URL" -v ON_ERROR_STOP=1 --single-transaction -f "$sql"
  done
fi

echo "migrations aplicadas para $SOURCE_SHA"
