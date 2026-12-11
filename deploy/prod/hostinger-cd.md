# CD protegido GitHub Actions → Hostinger

Fecha a lacuna do `production.yml`, que até então só gerava o artefato `production-candidate-<sha>` e deixava a publicação Hostinger humana. Este trilho **não** altera DNS, **não** cria provedores e **não** misture o candidato funcional do PR #402.

Relacionado: issue #403 (escopo), issue #216 (executor local Marques já usado para publicar `web-out`), PR técnico deste CD, candidato funcional #402.

## Princípios de segurança

- Job de deploy só após `promote-ready` e Environment GitHub `production` (aprovação manual).
- Nunca roda em `pull_request` e não usa `pull_request_target`.
- Dry-run por padrão (`HOSTINGER_CD_MODE=dry-run`).
- Execução só com `HOSTINGER_CD_MODE=execute` **e** `HOSTINGER_CD_CONFIRM=DEPLOY` **e** secrets/variables presentes.
- Segredos só no Environment `production`. Nunca no git, issues ou logs.
- Chave SSH de deploy sem root; Postgres permanece na rede da VPS (sem exposição pública).
- `SEED_ON_BOOT` permanece desligado.
- Artefato vinculado ao SHA imutável de `release.json`.

## Provisionamento único (se o acesso ainda não estiver no Environment)

Cadastre **somente nomes** abaixo no Environment `production`. Os valores ficam no painel do GitHub, nunca neste repositório.

### Variables

| Nome | Exemplo de forma |
|------|------------------|
| `PRODUCTION_API_URL` | `https://api.igrejadeusrf1.com.br` |
| `PRODUCTION_WEB_URL` | `https://igrejadeusrf1.com.br` |

### Secrets obrigatórios

| Nome | Uso |
|------|-----|
| `HOSTINGER_SSH_HOST` | Host da VPS já existente |
| `HOSTINGER_SSH_USER` | Usuário de deploy (não root) |
| `HOSTINGER_SSH_PRIVATE_KEY` | Chave privada restrita ao deploy |
| `HOSTINGER_WEB_REMOTE_PATH` | Diretório do portal estático já usado |
| `HOSTINGER_API_REMOTE_PATH` | Diretório/código da API já usado pelo compose |

### Secrets opcionais

| Nome | Uso |
|------|-----|
| `HOSTINGER_SSH_PORT` | Porta SSH (padrão 22) |
| `HOSTINGER_SSH_KNOWN_HOSTS` | Linha(s) de known_hosts do host |
| `HOSTINGER_BACKUP_MARKER_PATH` | Arquivo local na VPS que prova backup recente |
| `HOSTINGER_ADDITIVE_SQL_PATH` | Caminho na VPS para SQL aditivo já revisado |
| `HOSTINGER_COMPOSE_SERVICE_API` | Serviço compose (padrão `idbrf-prod`) |

Se esses secrets ainda não existirem, o dry-run do workflow lista exatamente os nomes faltantes. A issue #216 documenta que o computador Marques já publicou o front com conexão Hostinger autorizada; esse executor pode fazer o provisionamento único dos secrets no Environment, sem republicar o conteúdo deste repositório.

## Dry-run local

```bash
SOURCE_SHA=$(git rev-parse HEAD) \
PRODUCTION_API_URL=https://api.igrejadeusrf1.com.br \
PRODUCTION_WEB_URL=https://igrejadeusrf1.com.br \
node scripts/release/hostinger-cd-plan.mjs
```

Com artefato baixado:

```bash
HOSTINGER_CD_ARTIFACT_DIR=dist/prod \
HOSTINGER_CD_MODE=dry-run \
PRODUCTION_API_URL=https://api.igrejadeusrf1.com.br \
PRODUCTION_WEB_URL=https://igrejadeusrf1.com.br \
GITHUB_SHA=<sha40> \
node scripts/release/hostinger-cd-execute.mjs
```

## Execução protegida

1. Promover SHA homologado para a branch `production` (PR com review).
2. Workflow Production: lint → typecheck → test → build → segurança → Sonar gate.
3. Aprovar Environment `production` no job `promote-ready`.
4. Job `hostinger-cd` sempre faz dry-run do plano.
5. Só então, com secrets provisionados, um `workflow_dispatch` com `confirm_deploy=DEPLOY` e `HOSTINGER_CD_MODE=execute` no Environment pode publicar.
6. Pós-deploy: `/health`, `/ready`, `/meta`, `/release.json` com o mesmo SHA.
7. Rollback: restaurar `*.bak-<stamp>` de web/API na VPS e reiniciar o serviço, sem apagar o banco.

## O que este CD não faz

- Não publica o candidato #402 sozinho (código de produto permanece naquele PR).
- Não altera DNS/Traefik.
- Não reutiliza secrets de HML/Vercel.
- Não abre Docker socket, SSH root ou porta 5432 à internet.
- Não executa produção sem gates, backup verificável e secrets.
