# GO-LIVE produção — 10/12/2026

Registro operacional da publicação do ID Riacho 1 após aprovação visual de HML por Gustavo Marques.

## Commit publicado

| Superfície | SHA | Evidência |
|---|---|---|
| API Hostinger | `dfeaa7a05218cd78179834ae32f04963c42a7d2d` | `GET https://api.igrejadeusrf1.com.br/ready` → `commit=dfeaa7a05218`, `mfaBlocking=true`, `database=ok` |
| Portal Hostinger | `dfeaa7a05218cd78179834ae32f04963c42a7d2d` | `https://igrejadeusrf1.com.br/release.json` |
| Snapshot VPS | action `131054166` / snapshot `504004` | Criado antes da intervenção; TTL ~24h |

## Banco de produção

- Fonte oficial: Postgres 17 no VPS Hostinger (`postgresql-wajw`), banco de aplicação da igreja.
- Backup custom diário no volume `idbrf_db_backups` (OK em 10/12/2026 06:00 UTC).
- Dump pontual pré-intervenção: `idbrf-pre-prod-20261210T142125Z.dump` (SHA256 prefix `fa47ad8f7884dcc0`).
- Ensaio restore+anonimização isolado (sem porta pública): PASS — contagens preservadas; e-mails mascarados `anon+…@example.invalid`.
- Dump sanitizado para HML (somente no volume privado da VPS): `idbrf-hml-sanitized-20261210T145719Z.dump` (SHA256 prefix `f40d41e41c8d5ba4`). **Não versionado.**
- Migrations de produção: `prisma migrate deploy` aplicou 32 migrações pendentes; status final **59/59 up to date**.
- Contagens pós-migração: `users=1`, `persons=650`, `memberships=650`, `ministries=0`, `events=0`, `ledger=0`, `rosters=0`, `audit=24`, `grants=1`, `tables=119`.

## Configuração de runtime (prod)

- `IDBRF_RUNTIME_STAGE=production`
- `F11_MFA_BLOCKING=true` / `F11_MFA_ENFORCEMENT=PRIVILEGED`
- `SEED_ON_BOOT` ausente (desligado)
- SMTP Hostinger configurado (`EMAIL_TRANSPORT=smtp`, remetente institucional); `SMTP_SEND_ENABLED=0` até ensaio controlado autorizado
- Canais WhatsApp/Push: `noop` (sem simular integração live)
- Mercado Pago: sem cobrança real nesta janela

## Rollback

1. Restaurar snapshot VPS `504004` **ou** `pg_restore` do dump `idbrf-pre-prod-20261210T142125Z.dump` em janela controlada.
2. Recolocar o volume `idbrf-prod_idbrf_app_src` na build anterior e reiniciar `idbrf-prod`.
3. Redeploy do artefato web anterior no domínio apex.

## Pendências externas

| Item | Bloqueio |
|---|---|
| Promoção do alias HML Vercel para SHA `dfeaa7a` + `F11_MFA_BLOCKING=true` no deployment novo | Sem `VERCEL_TOKEN` neste ambiente |
| Carga do dump sanitizado no Neon HML (`idriacho1_hml`) | Sem credencial Neon do operador |
| Merge formal PR #233 (`main` → `production`) + aprovação Environment `production` | PR ainda draft; requer reviewer/Gustavo no GitHub |
| Disparo SMTP live (`SMTP_SEND_ENABLED=1`) e Mercado Pago produção | Autorização explícita + teste com destinatário controlado |
| Rotação de segredos expostos via painel Docker Hostinger | Recomendado após a janela de GO |

## URLs oficiais

- Portal: https://igrejadeusrf1.com.br/
- API: https://api.igrejadeusrf1.com.br/
- HML Pages: https://sistemaidbriachofundo-tech.github.io/igreja-deus-riacho-fundo-1/
- HML API (alias atual): https://id-riacho1-api-hml.vercel.app/
