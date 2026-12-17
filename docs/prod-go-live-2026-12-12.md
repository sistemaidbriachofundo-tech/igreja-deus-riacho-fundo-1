# Go-live produção — 11–12/12/2026 (SHA 8704cb3)

## Resumo
Publicação do tip `main` após merge dos PRs #402 e #404 na Hostinger já existente (sem DNS novo, sem Vercel prod, sem Servla).

- **SHA:** `8704cb3ccd2715562c109e682fe6454576e9c6bb`
- **Portal:** https://igrejadeusrf1.com.br
- **API:** https://api.igrejadeusrf1.com.br

## Evidências HTTP
| Check | Resultado |
|-------|-----------|
| `/release.json` | `sourceSha=8704cb3…`, `channel=production`, `apiOrigin` oficial |
| API `/ready` | `ready`, `database=ok`, `commit=8704cb3ccd27`, `mfaBlocking=true`, `authState=prisma` |
| API `/meta` | mesmo `sourceSha`, `stage=production` |
| `/login/` | 200, formulário ativo |
| Rotas app | `/app/`, ministérios, secretaria, Louvor, Atmosfera, membros → 200 |
| `/auth/me` sem JWT | 401 |

## Backup pré-promote
- Dump Postgres `idbrf-pre-prod-20261212T002446Z.dump` + restore isolado `RESTORE_VERIFY_OK`
- Contagens no dump: users=1, persons=650, memberships=650, ministries=0 (antes do SQL)
- Backup de conta Hostinger (arquivo) + snapshot VPS solicitados

## Dados aditivos
`scripts/release/prod-ministries-and-admissions.sql` aplicado: ministries=6 (atmosfera, louvor, adolescentes, homens, jovens, mulheres); admission_protocols=392. Prisma: 59 migrations, nenhuma pendente.

## CD (#404 / #403)
Código mergeado. Variables do Environment `production` iniciadas. Secrets SSH Hostinger **ainda** devem ser cadastrados no painel para execute via GitHub Actions. Branch `production` protegida: PR #233 aguarda review humano.

## Restrições respeitadas
Sem contratação, sem Servla, sem Vercel como produção, sem alteração de DNS, sem seed em prod, sem exclusão de dados.