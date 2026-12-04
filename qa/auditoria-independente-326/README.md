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

O comando não desliga MFA, não usa o preview como aceite e não grava senha nem token no relatório.

Para o web `756412ec` e a API `8d199d2d`, que são o mesmo código de API e de banco:

```bash
npm run local -- --product-root <checkout-756412ec> --sha 756412ecfe84c73240b730972a3e96946c61560f --database-url "$DATABASE_URL" --web-url http://127.0.0.1:3000
```

O aniversário grava o dia civil `1990-12-04` e procura avisos em `2026-12-04`. O retorno do grupo também abre criar convidado. `QA-CAIXA` é calculado na função pura com e sem o modo qa; a API local continua sem `IDBRF_RUNTIME_STAGE`. As respostas brutas ficam em `reports/saidas-backend/`. A sessão publicada segue bloqueada.

Para o SHA `e0c7e415`, reexecutando a matriz da #386 e as telas do caderno #387–389:

```bash
npm run local -- --product-root <checkout-e0c7e415> --sha e0c7e415883e290b360b6424ea4b5e9c17e431fe --database-url "$DATABASE_URL" --web-url http://127.0.0.1:3000
```

As cinco confirmações de Louvor usam a rota da tela e releem auditoria e histórico. O aniversário usa o dia civil da coluna `date`. O Excel é o arquivo gerado pelo produto. As capturas 1440 e 390 do caderno ficam em `reports/evidence/rf1-*.png`. O PDF original do caderno não está neste checkout. A sessão publicada segue bloqueada sem canal autorizado.

Para o SHA `759f2db5`, com prova isolada dos dois retornos da auditoria anterior:

```bash
npm run local -- --product-root <checkout-759f2db5> --sha 759f2db5d403d5c5e47da20ab02c9538d65310c3 --database-url "$DATABASE_URL" --web-url http://127.0.0.1:3000
```

As cinco respostas de Louvor usam atribuições próprias no Postgres. A segunda confirmação relê `updated_at`, a auditoria e o histórico. A jornada de comprovantes envia um PNG sintético e recusa texto puro. A API QA publicada e o web `dpl_6Nn5AXRq7p37HLNCvxNk5z2TSWaZ` não são este SHA.

Para o SHA `fb2ab8b3`, com a API `dcc0a40e` idêntica em `apps/api` e `packages`:

```bash
npm run local -- --product-root <checkout-fb2ab8b3> --sha fb2ab8b3df86dc5cf6a1d6b2c74c3d217c497e69 --database-url "$DATABASE_URL" --web-url http://127.0.0.1:3000
```

WhatsApp fica fora de escopo. Geocódigo real, sandbox do Mercado Pago, e-mail real e push físico permanecem bloqueados, cada um no próprio caso. A central local não representa os 21 avisos do QA publicado.

Para o SHA `a3a11f60`, matriz anterior e cenários legados de #359, #360 e #361:

```bash
npm run local -- --product-root <checkout-a3a11f60> --sha a3a11f60b336020449a62db738600ea31c7d172b --database-url "$DATABASE_URL" --web-url http://127.0.0.1:3000
```

WhatsApp real e geocódigo real sem prova ficam BLOCKED, não PASS. A planilha original e a sessão publicada continuam bloqueadas. Os builds `dpl_nuCFi7xdtmBfgZ3VKLULBJqNzTNT` e `dpl_6aitXZMA7PWopeHHNvazt4yqU8B2` ficam fora da matriz. Normalizar um telefone não conta como autorização de exposição.

Os casos do preview, da API QA publicada e do DEV autenticado saem em `reports/casos-externos.json` e não entram na contagem da matriz.

`DATABASE_URL` precisa apontar para Postgres em localhost. O script `src/subir-isolado.sh` sobe a API e o Next desse checkout sem seed de produção e sem provedor real de e-mail, WhatsApp ou pagamento. O relatório sai em `reports/relatorio.html` e `reports/relatorio.pdf`. Aceite publicado permanece falso.

Para repetir só a leitura de fonte:

```bash
npm run audit -- --product-root <checkout> --sha <sha-final> --ambiente dev-publicado --compare-root <checkout-deste-relatorio>
```

O relatório sai em `reports/`: `relatorio.html`, `matriz.json`, `matriz.csv`, `inventario.json`, `run.txt` e `coordenacao-326.json`.

Cobertura é `(PASS + FAIL) / total`. Aprovação é `PASS / (PASS + FAIL)`. Aceite permanece falso enquanto houver jornada obrigatória P0/P1 sem PASS.

A massa em `fixtures/` é fictícia. O OFX repete de propósito o mesmo identificador sintético para o futuro teste de duplicidade. Não há senha nem token.
