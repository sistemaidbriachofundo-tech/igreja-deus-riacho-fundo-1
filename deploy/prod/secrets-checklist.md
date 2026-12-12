# Checklist de secrets — Produção Hostinger

**Não versionar valores reais. Não colar senhas/PII no chat.**

Ambiente distinto de HML. Girar qualquer segredo que tenha aparecido em histórico de deploy.

## Obrigatórios na API (VPS)

| Variável | Regra |
|----------|-------|
| `SOURCE_SHA` | SHA completo do commit da API publicada. Passe no build da imagem se o checkout for disponibilizado sem metadados Git. O artefato compilado a partir do checkout já inclui o SHA. |
| `IDBRF_RUNTIME_STAGE` | `production` |
| `NODE_ENV` | `production` |
| `DATABASE_URL` | Postgres prod, `sslmode=require` ou `verify-full` |
| `PRODUCTION_DATABASE_HOST` | hostname exatamente igual ao da URL |
| `PRODUCTION_DATABASE_NAME` | nome do DB exatamente igual ao da URL |
| `JWT_SECRET` | ≥32 chars, **sem** `dev-only-`, exclusivo de prod |
| `CORS_ORIGIN` | CSV HTTPS do portal (ex. `https://igrejadeusrf1.com.br`) |
| `TRUST_PROXY` | saltos do Traefik/proxy (ex. `1`) |
| `F11_MFA_BLOCKING` | `true` |
| `AUTH_STATE_STORE` | **não** `memory` |
| `RATE_LIMIT_STORE` | **não** `memory` (usar store compartilhado) |
| `PRIVATE_BLOB_READ_WRITE_TOKEN` | bucket privado ≠ token público |
| `STORAGE_ROOT` | path privado no volume (não exposto na web) |
| `EVENT_MANUAL_PIX_KEY` | chave Pix da igreja (pagamento externo de eventos) |

## Proibidos em produção

| Item | Motivo |
|------|--------|
| `SEED_ON_BOOT=1` / `SEED_HML_MASS` | dados sintéticos |
| `HML_DEMO_PASSWORD_HASH` | só HML |
| Reusar `JWT_SECRET` / DB de HML ou Vercel | contaminação |
| Expor `5432` na internet | firewall só loopback / rede Docker |
| Commit de `.env` / chaves | vazamento |

O webhook de pagamento simulado é bloqueado em produção. Em DEV/HML, configure `EVENT_PAYMENT_WEBHOOK_SECRET` com ao menos 32 caracteres quando precisar testar o webhook. A confirmação manual pelo painel usa autenticação e auditoria do operador.

## GitHub (pipeline)

| Item | Onde |
|------|------|
| `SONAR_TOKEN` | Environment `SONAR_TOKEN` |
| Environment `production` + reviewers | Settings → Environments |
| `PRODUCTION_API_URL` | Variables, `https://api.igrejadeusrf1.com.br` |
| `PRODUCTION_WEB_URL` | Variables |

## CD Hostinger (Environment `production`)

Nomes apenas — ver `deploy/prod/hostinger-cd.md`. Valores nunca neste repositório.

| Nome | Obrigatório |
|------|-------------|
| `HOSTINGER_SSH_HOST` / `USER` / `PRIVATE_KEY` / `KNOWN_HOSTS` | sim |
| `HOSTINGER_WEB_REMOTE_PATH` / `API_REMOTE_PATH` (`current`) | sim |
| `HOSTINGER_WEB_RELEASES_ROOT` / `API_RELEASES_ROOT` | sim |
| `HOSTINGER_BACKUP_MARKER_PATH` | sim |
| `HOSTINGER_COMPOSE_DIR` | sim |
| `HOSTINGER_ALLOWED_REMOTE_PREFIXES` | sim |
| `HOSTINGER_DB_BACKUP_HELPER` / `HOSTINGER_MIGRATE_HELPER` | sim |
| `HOSTINGER_TOPOLOGY` (variable) | sim |
| `HOSTINGER_HML_EVIDENCE_SHA` + `HOSTINGER_HML_ARTIFACT_DIGEST` | sim para execute |
| `HOSTINGER_CD_MFA_ATTESTATION` (variable) | sim para execute |
| `HOSTINGER_*_SHARED_DIR` | recomendado |
| `HOSTINGER_WEB_SSH_*` | sim se `split-portal` |

Menor ação do operador: instalar os 2 helpers em `deploy/prod/remote/`, criar `db.env`+layout `releases/current/shared` na VPS, cadastrar secrets/vars no Environment. Detalhes em `deploy/prod/hostinger-cd.md`.

## Antes do DNS

- [ ] Backup / ensaio de restore do Postgres prod (vazio ou sintético isolado)
- [ ] `/health` e `/ready` OK na API interna
- [ ] Após publicar o portal e a API, rodar `npm run release:preflight` com o SHA do artefato e confirmar `/login/`, `/release.json`, `/meta` e `/ready`
- [ ] Frontend do artefato `production-candidate-*` com `NEXT_PUBLIC_ADMIN_PRODUCTION=true`, `NEXT_PUBLIC_HML_ENABLED=false` e a API oficial
- [ ] Conferir login, MFA e acesso por função com uma conta autorizada de produção
- [ ] Autorização explícita para corte de DNS
