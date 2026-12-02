# Auditoria independente #326

Esta pasta julga o SHA indicado sem alterar `apps/` nem `packages/`. A leitura de fonte continua valendo. Com `--local-api` e um Postgres descartável, as jornadas usam contas sintéticas e MFA ligado. PNG, HTTP 200 e o preview da Vercel não aprovam caso. O DEV publicado segue bloqueado sem credencial autorizada.

## Executar

Na pasta `qa/auditoria-independente-326`:

```bash
npm test
npm run audit -- --sha 4fac7266a1d987a7d812050dc52b5898b56726cb
```

Para repetir no SHA consolidado, com jornadas no Postgres local descartável:

```bash
npm run local -- --product-root <checkout> --sha <sha> --database-url "$DATABASE_URL"
```

O comando não desliga MFA, não usa o preview como aceite e não grava senha nem token no relatório. A geração completa do Louvor por função só entra no SHA seguinte `de6280f`.

Para repetir só a leitura de fonte:

```bash
npm run audit -- --product-root <checkout> --sha <sha-final> --ambiente dev-publicado --compare-root <checkout-deste-relatorio>
```

O relatório sai em `reports/`: `relatorio.html`, `matriz.json`, `matriz.csv`, `inventario.json`, `run.txt` e `coordenacao-326.json`.

Cobertura é `(PASS + FAIL) / total`. Aprovação é `PASS / (PASS + FAIL)`. Aceite permanece falso enquanto houver jornada obrigatória P0/P1 sem PASS.

A massa em `fixtures/` é fictícia. O OFX repete de propósito o mesmo identificador sintético para o futuro teste de duplicidade. Não há senha nem token.
