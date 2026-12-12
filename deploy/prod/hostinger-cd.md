# CD protegido GitHub Actions → Hostinger

Fecha a lacuna do `production.yml` com publicação Hostinger protegida. **Não** altera DNS, **não** cria provedores e **não** mistura o candidato funcional do PR #402.

Relacionado: #403, #216, PR técnico deste CD, candidato #402 (`scripts/release/prod-*.sql` entra no pacote quando presente na árvore).

## Princípios

- Só em `refs/heads/production` (também no dispatch), após `promote-ready` + Environment `production`.
- Dry-run padrão; execute exige DEPLOY + secrets + MFA + evidência HML (SHA **e** digest do artefato).
- `known_hosts` pinado (host exato ou hash `|1|`, sem curinga); sem credencial de banco no CI.
- Backup Postgres via helper remoto (`pg_dump` + restore em DB isolado + recibo). **Nunca** restaura o dump em produção automaticamente.
- Pacote `dist/prod/migrations/` obrigatório (`migrationsRequired=true` no release; sem flag de desligar).
- Promote atômico: `releases/<sha>` + `ln -sfn` + `mv -Tf` no symlink `current`; `shared/` guarda `.env*`, `.htaccess`, `.well-known`.
- Ordem: DB backup → tree backup → stage API → migrate helper → promote API → `docker compose --project-directory` com `--force-recreate` e leitura do SHA dentro do container → verify → portal. O `rsync --delete` só atinge o stage, nunca o `current`.
- Rollback de symlink + recreate + checagem de SHA/health quando possível.

## Menor ação do operador Hostinger (provisionamento único)

1. Copiar para a VPS (modo `750`, dono = usuário de deploy), sem alterar o site que já está no ar:
   - `deploy/prod/remote/idbrf-pg-backup-verify.sh` → `/opt/idbrf/bin/idbrf-pg-backup-verify`
   - `deploy/prod/remote/idbrf-migrate-apply.sh` → `/opt/idbrf/bin/idbrf-migrate-apply`
2. Criar **só na VPS** `/opt/idbrf/shared/db.env` com `PRODUCTION_DATABASE_URL=...`. Esse arquivo não entra no GitHub. O `schema.prisma` vai no artefato; não é preciso copiá-lo à parte.
3. Apontar a API e o portal para o layout `releases/<sha>/` + symlink `current` + `shared/` (`.env*`, `.htaccess`, `.well-known`). Volumes de banco e uploads ficam fora de `releases/`.
4. No Environment `production`, cadastrar os nomes da tabela abaixo. Valores só no painel.
5. No artefato que a HML já aprovou, calcular o digest do tree e gravar as variables:
   ```bash
   node --input-type=module -e 'import { computeArtifactDigest } from "./scripts/release/hostinger-cd-execute.mjs"; console.log(computeArtifactDigest("dist/prod"))'
   ```
   `HOSTINGER_HML_EVIDENCE_SHA` é o SHA40 desse artefato. `HOSTINGER_HML_ARTIFACT_DIGEST` é o sha256 impresso (inclui `release.json`, manifests web/API, `migrations/manifest.json`, `apply.sql` e `schema.prisma`).
6. **Não** liberar `hostinger_cd_mode=execute` antes do review deste PR.

Alternativa já usada na #216: o worker Marques pode fazer os passos 1–4.

## Variables

| Nome | Forma |
|------|-------|
| `PRODUCTION_API_URL` | URL pública da API |
| `PRODUCTION_WEB_URL` | URL pública do portal |
| `HOSTINGER_TOPOLOGY` | `shared-vps` ou `split-portal` |
| `HOSTINGER_HML_EVIDENCE_SHA` | SHA40 homologado |
| `HOSTINGER_HML_ARTIFACT_DIGEST` | sha256 do tree (release+web+api+migrations manifest) |
| `HOSTINGER_CD_MFA_ATTESTATION` | `CONFIRMED` após MFA do operador |

## Secrets obrigatórios

| Nome | Uso |
|------|-----|
| `HOSTINGER_SSH_*` + `KNOWN_HOSTS` | VPS da API |
| `HOSTINGER_WEB_REMOTE_PATH` | Symlink `current` do portal |
| `HOSTINGER_API_REMOTE_PATH` | Symlink `current` da API |
| `HOSTINGER_WEB_RELEASES_ROOT` / `HOSTINGER_API_RELEASES_ROOT` | Raiz `releases/` |
| `HOSTINGER_BACKUP_MARKER_PATH` | Recibo agregado pré-promote |
| `HOSTINGER_COMPOSE_DIR` | Diretório compose |
| `HOSTINGER_ALLOWED_REMOTE_PREFIXES` | Allowlist CSV |
| `HOSTINGER_DB_BACKUP_HELPER` | Path do helper pg_dump/verify |
| `HOSTINGER_MIGRATE_HELPER` | Path do helper Prisma+SQL |

Opcionais: portas, `HOSTINGER_*_SHARED_DIR`, `HOSTINGER_COMPOSE_SERVICE_API`, e `HOSTINGER_WEB_SSH_*` se `split-portal`.

## Pacote de migrations

O job Build sempre roda `scripts/release/pack-production-migrations.mjs`:

- Copia `packages/db/prisma/migrations` → `dist/prod/migrations/prisma` e `schema.prisma` ao lado
- Gera `dist/prod/migrations/apply.sql` (prova versionada) e `manifest.json` com hashes
- Força `release.json.migrationsRequired=true` com o sha256 do manifesto final. Não há variável para desligar.

O apply remoto usa o helper (Prisma migrate deploy + SQL aditivo em transação). Sem pacote, o CD falha.

## Testes locais

```bash
node --test \
  scripts/release/hostinger-cd-plan.test.mjs \
  scripts/release/pack-production-migrations.test.mjs \
  scripts/release/hostinger-cd-execute.test.mjs
```

## O que este CD não faz

- Não publica #402 sozinho; não altera DNS; não reutiliza secrets HML/Vercel.
- Não coloca URL do Postgres no Actions; não restaura dump em produção.
- Não executa produção sem review + provisionamento + gates.
