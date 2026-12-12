# Roteiro único — sessão local Marques (SHA `df760a4a`)

Este agente **não tem** SSH Hostinger, `VERCEL_TOKEN` nem senha sintética. **Não** repetir tentativas SSH daqui. O par preview web↔API do tip `df760a4a` já foi confirmado pelo operador (HTTP 200 em `/release.json` e `/ready`, MFA true). **Não** disparar outro build desse par.

Autorização de publicação existe, mas **não** contornar gates (#404 review + Environment `production` + backup/recibo). Não publicar segredos. Não declarar produção sem verificação real pós-deploy.

## A) Fechar evidências funcionais HML (sintético, sem efeitos externos)

No computador Marques, com as URLs do par preview já READY:

```bash
export CANDIDATE_SHA=df760a4a6e2ea41d8f59b3b3022ac6f369541b9d
export WEB_ORIGIN='https://<web-preview-df760a4a>'   # sem barra final
export API_ORIGIN='https://<api-preview-candidato>'  # a mesma de web/release.json.apiOrigin
export HML_DEMO_PASSWORD='…'                         # só no shell local; nunca no git/PR
# Opcional (escrita sintética): export ALLOW_HML_WRITE_TESTS=yes

node scripts/hml/candidate-pair-smoke.mjs
```

Critérios PASS (impressos pelo script, sem tokens/senhas):

| Checagem | Esperado |
|----------|----------|
| `GET $WEB_ORIGIN/release.json` | `sourceSha=$CANDIDATE_SHA`, `apiOrigin=$API_ORIGIN` |
| `GET $API_ORIGIN/health` | 200 |
| `GET $API_ORIGIN/ready` | 200, `database=ok`, `mfaBlocking=true`, `authState=prisma`, `commit` = 12 hex do SHA |
| `GET $API_ORIGIN/meta` | `sourceSha=$CANDIDATE_SHA` |
| `GET $API_ORIGIN/auth/me` | 401 sem JWT |
| Login sintético (se `HML_DEMO_PASSWORD`) | secretaria / pastor / membro **somente** `@example.test`; sem e-mail/WhatsApp/cobrança |

SQL aditivo (já ensaiado isolado no CI agent; repetir local se quiser):

```bash
node scripts/release/validate-prod-sql-isolated.mjs
```

Aplicar `scripts/release/prod-ministries-and-admissions.sql` na HML **só** com credencial HML autorizada, em transação, depois do smoke. Nunca em produção neste passo.

## B) Atualizar Hostinger existente (sem remodelagem)

Infra já usada no go-live 10/12 (`docs/prod-go-live-2026-12-10.md`). Preferir o CD do #404 em vez de SSH ad hoc.

### B1 — Provisionamento único (se Environment `production` ainda vazio)

Seguir `deploy/prod/hostinger-cd.md` no tip do #404 (`cursor/cd-hostinger-protegido-d0e8`):

1. Instalar helpers `idbrf-pg-backup-verify` e `idbrf-migrate-apply` na VPS (mode 750).
2. `db.env` **só na VPS**; layout `releases/<sha>` + `current` + `shared/` (`.env*`, `.htaccess`, `.well-known`).
3. Cadastrar secrets/vars no Environment GitHub `production` (valores só no painel).
4. Calcular digest do artefato HML aprovado → `HOSTINGER_HML_EVIDENCE_SHA` + `HOSTINGER_HML_ARTIFACT_DIGEST`.

### B2 — Publicar o candidato (gates)

1. Merge #402 → `main` (após evidências A).
2. PR `main` → `production` + CI/Sonar.
3. Aprovar Environment `production` (MFA do operador).
4. Workflow Production: dry-run do `hostinger-cd`; execute só com `confirm_deploy=DEPLOY` + `hostinger_cd_mode=execute` + secrets.
5. Pós-deploy: `npm run release:preflight` com origens oficiais e SHA publicado.
6. **Não** alterar DNS/Traefik nesta janela se o apex já aponta para a Hostinger atual.

### B3 — Se o CD #404 ainda não estiver mergeado

Publicação manual Marques (mesma topologia, sem reinventar):

1. Snapshot/backup VPS + `pg_dump` (ensaio restore isolado, **não** restore em cima de prod).
2. Publicar **API** do artefato do SHA → recreate compose no diretório já usado.
3. Aplicar Prisma migrate + SQL aditivo em transação (credencial de migração local).
4. Publicar **portal** `web-out` no path estático já usado.
5. Conferir `/health`, `/ready`, `/meta`, `/release.json` com o mesmo SHA.
6. Rollback = recolocar release anterior + restart (como 10/12).

## O que este roteiro proíbe

- Novo build do par preview `df760a4a` sem necessidade.
- Promover aliases estáveis QA/HML “para facilitar”.
- `SEED_ON_BOOT=1` / massa em produção.
- Declarar produção publicada sem os HTTP oficiais batendo o SHA.
