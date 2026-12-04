#!/usr/bin/env bash
# Sobe API e Next do checkout indicado contra um Postgres só em localhost.
# Não usa HML, produção, seed de boot, e-mail, WhatsApp ou pagamento real.
set -euo pipefail
ROOT="${1:-}"
if [[ -z "$ROOT" || ! -f "$ROOT/package.json" ]]; then
  echo "Uso: subir-isolado.sh <checkout-do-produto>" >&2
  exit 2
fi
DATABASE_URL="${DATABASE_URL:-postgresql://qa:qa-local-only@127.0.0.1:5432/auditoria326?schema=public}"
python3 - "$DATABASE_URL" <<'PY'
import sys
from urllib.parse import urlparse
url = urlparse(sys.argv[1])
host = (url.hostname or "").lower()
if host not in {"localhost", "127.0.0.1", "::1"}:
    raise SystemExit("Postgres fora de localhost.")
blob = sys.argv[1].lower()
if any(piece in blob for piece in ("neon", "vercel", "hostinger", "amazonaws", "supabase", "render.com")):
    raise SystemExit("Destino de banco recusado.")
if any(piece in url.path.lower() for piece in ("hml", "prod")):
    raise SystemExit("Nome de banco recusado.")
PY
export DATABASE_URL
export NODE_ENV=development
export JWT_SECRET="${JWT_SECRET:-dev-only-jwt-secret-change-me-32chars!}"
export API_PORT=3001
export PORT=3001
export NEXT_PUBLIC_API_URL="${NEXT_PUBLIC_API_URL:-http://127.0.0.1:3001}"
export NEXT_PUBLIC_BASE_PATH=""
# O painel só renderiza com esta chave. A API continua sendo a de localhost, não o HML publicado.
export NEXT_PUBLIC_HML_ENABLED=true
export F11_MFA_BLOCKING=true
export EKLESIA_ENABLE_ROSTER_NOTIFICATIONS=false
export CHANNELS_PROVIDER=noop
export WHATSAPP_PROVIDER=noop
export EMAIL_PROVIDER=noop
export PUSH_PROVIDER=noop
export EMAIL_TRANSPORT=test
export EVENT_PAYMENT_WEBHOOK_SECRET="${EVENT_PAYMENT_WEBHOOK_SECRET:-local-audit-326-webhook-secret-not-real}"
unset SEED_ON_BOOT SEED_HML_MASS HML_DEMO_PASSWORD_HASH IDBRF_RUNTIME_STAGE
cd "$ROOT"
npx prisma migrate deploy --schema packages/db/prisma/schema.prisma
npm run db:seed
nohup npm run start:dev -w @idbrf/api > /tmp/auditoria-api.log 2>&1 &
echo $! > /tmp/auditoria-api.pid
nohup npm run dev -w @idbrf/web > /tmp/auditoria-web.log 2>&1 &
echo $! > /tmp/auditoria-web.pid
echo "API e Next iniciados. Logs em /tmp/auditoria-api.log e /tmp/auditoria-web.log"
