# Auditoria independente #326

Esta pasta julga rotas, menu e autorização no fonte do SHA indicado. Ela não altera `apps/`, `packages/` nem banco, e não chama API, Vercel, Neon, pagamento ou notificação.

PASS só entra quando o fonte confirma a regra. Existir um PNG ou receber HTTP 200 não é caso desta suíte e não pode ser marcado como PASS. Jornada de tela, persistência e viewport ficam BLOCKED até haver sessão autorizada no DEV publicado do SHA consolidado.

## Executar

Na pasta `qa/auditoria-independente-326`:

```bash
npm test
npm run audit -- --sha 4fac7266a1d987a7d812050dc52b5898b56726cb
```

Para repetir no SHA final da integração #332–#337, com a árvore daquele commit em outro diretório:

```bash
npm run audit -- --product-root <checkout> --sha <sha-final> --ambiente dev-publicado --compare-root <checkout-deste-relatorio>
```

O relatório sai em `reports/`: `relatorio.html`, `matriz.json`, `matriz.csv`, `inventario.json`, `run.txt` e `coordenacao-326.json`.

Cobertura é `(PASS + FAIL) / total`. Aprovação é `PASS / (PASS + FAIL)`. Aceite permanece falso enquanto houver jornada obrigatória P0/P1 sem PASS.

A massa em `fixtures/` é fictícia. O OFX repete de propósito o mesmo identificador sintético para o futuro teste de duplicidade. Não há senha nem token.
