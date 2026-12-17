# Pareamento isolado web ↔ API candidatos (sem aliases estáveis)

Objetivo: validar o SHA candidato em preview HML **sem** promover `id-riacho1-api-qa`, `id-riacho1-api-hml` nem configurações globais de QA.

## O que foi corrigido no manifesto

O `postbuild` do web (`apps/web/scripts/write-build-release.mjs`) grava `/release.json` com:

- `channel: "preview"` (nunca `github-pages` fora do push da `main`)
- `sourceSha`: SHA40 real (`SOURCE_SHA` / `VERCEL_GIT_COMMIT_SHA` / `GITHUB_SHA` / git)
- `apiOrigin`: origem **efetivamente usada** no build (`NEXT_PUBLIC_CANDIDATE_API_URL` em preview, senão `NEXT_PUBLIC_API_URL`)

## Procedimento de integração (operador)

1. Manter os dois deployments preview do mesmo SHA já READY (não promover alias).
2. Copiar a URL HTTPS do **API preview candidato** (deployment, não o domínio estável de QA).
3. No projeto **web** Vercel, criar override **somente no deployment/branch preview** (não em Production / não no env global de QA):
   - `NEXT_PUBLIC_CANDIDATE_API_URL=<url-do-api-preview-candidato>`
4. Redeployar só o web preview (mesmo SHA). Não alterar aliases `*-qa` / `*-hml`.
5. Conferir:
   - `GET <web-preview>/release.json` → `sourceSha` = SHA40, `apiOrigin` = URL do passo 2
   - `GET <api-preview>/meta` → `sourceSha` igual
   - `GET <api-preview>/ready` → `commit` = 12 hex do SHA, `mfaBlocking=true`, `authState=prisma`
6. SQL aditivo: rodar `node scripts/release/validate-prod-sql-isolated.mjs` (Postgres descartável). Só depois, em HML com credencial autorizada, aplicar `scripts/release/prod-ministries-and-admissions.sql` em transação. Nunca em produção neste passo.
7. Só considerar HML integrada quando web e API candidatos publicarem o **mesmo** SHA e o web apontar para a API candidata via `apiOrigin`.

## O que não fazer

- Não apontar o alias estável de QA/HML para o SHA candidato “só para testar”.
- Não gravar URL de banco ou tokens no repositório.
- Não executar o SQL aditivo em produção antes do CD protegido (#404) + gates.
