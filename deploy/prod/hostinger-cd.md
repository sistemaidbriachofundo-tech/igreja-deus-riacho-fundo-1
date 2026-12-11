# CD protegido GitHub Actions → Hostinger

Fecha a lacuna do `production.yml`, que até então só gerava o artefato `production-candidate-<sha>` e deixava a publicação Hostinger humana. Este trilho **não** altera DNS, **não** cria provedores e **não** mistura o candidato funcional do PR #402.

Relacionado: issue #403 (escopo), issue #216 (executor local Marques já usado para publicar `web-out`), PR técnico deste CD, candidato funcional #402.

## Princípios de segurança

- Job de deploy só em `refs/heads/production` (também em `workflow_dispatch`), após `promote-ready` e Environment GitHub `production`.
- Nunca roda em `pull_request` e não usa `pull_request_target`.
- Dry-run por padrão (`HOSTINGER_CD_MODE=dry-run`).
- Execução só com `HOSTINGER_CD_MODE=execute` **e** `HOSTINGER_CD_CONFIRM=DEPLOY` **e** secrets/variables presentes **e** MFA do operador **e** evidência HML do mesmo SHA.
- `HOSTINGER_SSH_KNOWN_HOSTS` obrigatório e pinado (`StrictHostKeyChecking=yes`).
- Backup real + restore verificado **antes** de promover; rollback automático no código se a publicação falhar.
- Staging atômico (`.cd-stage-<sha>`) e promote; **nunca** `rsync --delete` direto no live.
- Ordem fixa: backup → API (stage/promote) → migrations versionadas se exigidas → `docker compose` no `HOSTINGER_COMPOSE_DIR` → verificação API/MFA → portal.
- Caminhos remotos restritos a `HOSTINGER_ALLOWED_REMOTE_PREFIXES`; configs/persistência preservadas.
- Topologia explícita: `shared-vps` ou `split-portal` (portal pode ter SSH separado da VPS da API).
- Segredos só no Environment `production`. Nunca no git, issues ou logs.
- `SEED_ON_BOOT` permanece desligado.
- Artefato: `release.json`, `web-out/release.json` e `api/dist/release-identity.json` devem coincidir com `GITHUB_SHA`.

## Provisionamento único (se o acesso ainda não estiver no Environment)

Cadastre **somente nomes** abaixo no Environment `production`. Os valores ficam no painel do GitHub, nunca neste repositório. **Não habilitar execute nem provisionar acesso** até o PR técnico deste CD estar aprovado com os testes de rollback.

### Variables

| Nome | Forma |
|------|-------|
| `PRODUCTION_API_URL` | `https://api.igrejadeusrf1.com.br` |
| `PRODUCTION_WEB_URL` | `https://igrejadeusrf1.com.br` |
| `HOSTINGER_TOPOLOGY` | `shared-vps` ou `split-portal` |
| `HOSTINGER_HML_EVIDENCE_SHA` | SHA40 do conteúdo homologado (igual ao candidato) |
| `HOSTINGER_CD_MFA_ATTESTATION` | `CONFIRMED` apenas após MFA do operador na aprovação |
| `HOSTINGER_RELEASE_REQUIRES_MIGRATION` | `0` ou `1` |

### Secrets obrigatórios

| Nome | Uso |
|------|-----|
| `HOSTINGER_SSH_HOST` | Host da VPS da API |
| `HOSTINGER_SSH_USER` | Usuário de deploy (não root) |
| `HOSTINGER_SSH_PRIVATE_KEY` | Chave privada restrita ao deploy |
| `HOSTINGER_SSH_KNOWN_HOSTS` | Linha(s) pinadas de known_hosts |
| `HOSTINGER_WEB_REMOTE_PATH` | Diretório do portal estático já usado |
| `HOSTINGER_API_REMOTE_PATH` | Diretório da API já usado pelo compose |
| `HOSTINGER_BACKUP_MARKER_PATH` | Marcador gravado após backup/restore verificados |
| `HOSTINGER_COMPOSE_DIR` | Diretório do compose na VPS |
| `HOSTINGER_ALLOWED_REMOTE_PREFIXES` | Prefixos absolutos permitidos (CSV) |

### Secrets opcionais / split-portal

| Nome | Uso |
|------|-----|
| `HOSTINGER_SSH_PORT` | Porta SSH da VPS (padrão 22) |
| `HOSTINGER_COMPOSE_SERVICE_API` | Serviço compose (padrão `idbrf-prod`) |
| `HOSTINGER_WEB_SSH_HOST` | Host do portal quando `split-portal` |
| `HOSTINGER_WEB_SSH_USER` | Usuário SSH do portal |
| `HOSTINGER_WEB_SSH_PRIVATE_KEY` | Chave do portal |
| `HOSTINGER_WEB_SSH_KNOWN_HOSTS` | known_hosts pinado do portal |
| `HOSTINGER_WEB_SSH_PORT` | Porta SSH do portal |

Se esses secrets ainda não existirem, o dry-run do workflow lista exatamente os nomes faltantes. A issue #216 documenta que o computador Marques já publicou o front com conexão Hostinger autorizada; esse executor pode fazer o provisionamento único dos secrets no Environment, sem republicar o conteúdo deste repositório.

## Migrations

Quando `migrationsRequired` no `release.json` ou `HOSTINGER_RELEASE_REQUIRES_MIGRATION=1`:

1. O artefato deve conter `dist/prod/migrations/apply.sql` versionado.
2. O executor calcula sha256, copia para a VPS, confere o hash e aplica com `psql --single-transaction`.
3. Não há SQL remoto “solto” sem transporte/hash.

## Dry-run local

```bash
SOURCE_SHA=$(git rev-parse HEAD) \
PRODUCTION_API_URL=https://api.igrejadeusrf1.com.br \
PRODUCTION_WEB_URL=https://igrejadeusrf1.com.br \
HOSTINGER_TOPOLOGY=shared-vps \
node scripts/release/hostinger-cd-plan.mjs
```

Testes simulados (incluindo falha e rollback):

```bash
node --test scripts/release/hostinger-cd-plan.test.mjs scripts/release/hostinger-cd-execute.test.mjs
```

## Execução protegida

1. Homologar o mesmo SHA em HML e registrar em `HOSTINGER_HML_EVIDENCE_SHA`.
2. Promover SHA para a branch `production` (PR com review).
3. Workflow Production: lint → typecheck → test → build → segurança → Sonar gate.
4. Aprovar Environment `production` no job `promote-ready` com MFA do operador (`HOSTINGER_CD_MFA_ATTESTATION=CONFIRMED`).
5. Job `hostinger-cd` sempre avalia o plano; execute só com todos os gates.
6. Pós-deploy: `/health`, `/ready` (MFA + Prisma), `/meta`, `/release.json` com o mesmo SHA.
7. Rollback automático a partir de `.cd-bak-<stamp>` se qualquer etapa pós-backup falhar.

## O que este CD não faz

- Não publica o candidato #402 sozinho (código de produto permanece naquele PR).
- Não altera DNS/Traefik.
- Não reutiliza secrets de HML/Vercel.
- Não abre Docker socket, SSH root ou porta 5432 à internet.
- Não executa produção sem gates, backup verificável, known_hosts pinado e secrets.
