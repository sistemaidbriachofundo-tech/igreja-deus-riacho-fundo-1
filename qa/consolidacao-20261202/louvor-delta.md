# Delta Louvor da #340

Base consolidada `7af5200a2020770dcaf3a526cd589b2aaa87c554`, que já contém a #335 e o OFX `e8fccdae`.
Entrou só `523a999c1939ce18e39e98154c2acef0c09cff28`, cherry-pick `bc41d081`.
Nenhum arquivo alterado depois da #335 no consolidado coincidiu com os arquivos deste delta. A #335 e a #336 não foram reaplicadas.

## Suítes

```
shared: 125 passaram, 0 falharam
api jest: 151 suítes passaram, 1 pulada; 1059 testes passaram, 3 pulados, 1062 no total
web vitest: 97 arquivos, 644 testes, 0 falhas
tsc api e web: OK
```

SHA-256

```
f1bc1077754cbd4363256f39cd0706b253e61cc73e4e2b5291bee89cafb086f8  api-louvor-regression.log
8a846c361f1d2bf105489f0d68eb01d5266bcf36f93f8cda437e9d05329c71e7  web-louvor-regression.log
2b7f368706ca1b73b635fe4ab86aed05ef887fc7a8c7a14cb92067e31305d7ea  api-qa-smoke-louvor.json
```

## Negativos de habilitação, persistência e RBAC

Passaram dentro da suíte da API e do pacote compartilhado:

- ministro escalado, sem cargo de liderança, não gera o mês
- outro líder do grant não gera o mês sem ser a liderança geral
- preparar o Louvor cria as funções e não habilita as pessoas
- designação ou substituição sem a função é recusada
- vaga de Louvor sem função não é preenchida; o habilitado é aceito
- a trava de função do Louvor não se aplica à Atmosfera
- vaga genérica fica aberta e não recebe quem não tem função
- janeiro/2027 sorteia uma pessoa por função, sem repetir no mesmo culto
- bateria sem baterista permanece aberta e não usa o guitarrista
- baterista impedido não entra em outra função
- ministro impedido também fica de fora

Nenhum banco de QA, HML ou produção foi gravado.

## API QA publicada

`node qa/security-f11/src/qa-api-smoke.mjs`, sem `--login-check`.
Origem `https://id-riacho1-api-qa.vercel.app`, commit observado `5f32bb3fd400`, `mfaBlocking: true`.
`/ready` e `/health` 200; `/auth/me`, `/audit-logs` e `/credentials/me` 401; métricas internas 404.
Esse alcance não é o deploy deste delta.
