# Consolidação das frentes #349, #350, #351 e #353

Base: `bd40f0d95d4f26c1fe536198a6fa7119aa98029d` em `dev/fechamento-20261202`.
Isto não é aceite. `main`, HML, produção, alias, proteção e banco compartilhado não foram alterados.

## Ordem

1. #349 `8f88e01bf67033b06269f4c16175201e53b0b9b4` — comprovantes e leitura da ordem de culto.
2. #351 `e8f1ac73188a4530424397bbc0328c503997d40f` — só o delta sobre a #349, liturgia de Riacho.
3. #350 `c9baa5a006af7fb5df0730dac911cf4de3e72180` — Conexões, mapas, grupos e aniversariantes.
4. #353 `ef55279a37703d1d2091ab05d529627fc4e16d88` — caixa do líder e escala ministerial do evento, por último.

Não houve conflito de arquivo entre #350, #353 e a pilha #349/#351. Os arquivos de cada entrega, no resultado, batem com o SHA de origem. A diferença da #349 para o HEAD são só os quatro arquivos que a #351 altera em seguida. Deltas anteriores (OFX, Louvor por função, menu, inscrição sem evento) não foram reaplicados.

## Correção antes de publicar

A #353 tirou o líder do relatório de inscrições. O teste de jornada ainda esperava que o líder do próprio evento lesse esse relatório. A asserção passou a exigir 403 para o líder e para o líder de outro ministério. A regra de segurança ficou.

## Suítes neste HEAD

| Suíte | Resultado |
| --- | --- |
| shared | 127 passaram, 0 falharam |
| API Jest | 154 suítes passaram, 1 pulada; 1075 testes passaram, 3 pulados |
| web Vitest | 105 arquivos, 665 testes, 0 falharam |
| typecheck API e web | passou |

SHA-256 dos logs locais:

```
463da415a51a50e15f69b13737b5fc72290354a03cb26b8428901c9c19685d7d  api-consolida-2.log
ee80ae1928fb7c45688d76bf5351691a213122d3ef9babe782b5a15aa0be2225  web-consolida.log
b17c1b09ea584ae384635e6e52b52b81c7e491e591b1440c5540e4d24c7825ee  shared-only.log
```

Os testes de caixa, escala por ministério, OFX concorrente, Louvor, Atmosfera, trilhas, grupos, aniversariantes e liturgia estão dentro dessas suítes. Nenhum WhatsApp, e-mail ou pagamento saiu da máquina.

## Postgres descartável

Cluster PostgreSQL 16 local, banco `idbrf_fechamento_descartavel` em `127.0.0.1`, criado vazio. `prisma migrate deploy` aplicou 57 migrações, inclusive `20261202235900_ministry_event_rosters`. Os índices conferidos foram `rosters_portal_event_id_ministry_id_key` e `rosters_portal_event_without_ministry_key`. O banco foi apagado em seguida. Nenhum banco compartilhado foi usado.

## Quatro casos instáveis da #345

No SHA `671c1c9`, a primeira passagem falhou e o reteste imediato, no mesmo checkout e no mesmo Postgres local, passou:

- `TELA-LOGIN` e `TELA-ATIVAR-ACESSO`: o Next ainda compilava.
- `E2E-MEMBRO-ESCALA`: a vaga designada ainda estava em rascunho.
- `LOUVOR-JAN2027-RESPOSTA`: a substituição tentou o candidato que já ocupava o dia.

O relatório da #345 (`qa/auditoria-independente-326/reports/defeitos-integrador.md` no SHA `4214a920`) diz que não restou defeito de produto nesses quatro. O FAIL real daquela rodada era `TELA-EVENTOS-INSCRICAO`, já corrigido em `bd40f0d9` e retestado PASS. Eles não foram reexecutados nesta consolidação; a classificação acima é a da #345.

## Lacunas que continuam

- Geocodificação: o mapa usa a região administrativa do endereço localizado. Endereço ambíguo, só de rua ou de outro estado não ganha ponto. Não há consulta a um serviço externo de geocódigo.
- WhatsApp: a prévia do aniversariante copia a mensagem nesta tela e não abre o WhatsApp. Nenhum aviso real foi enviado.
- Planilha da ordem de culto: o arquivo combinado com o responsável e o `worshipOrder.ts` do Kairos não estão no repositório. A liturgia segue `buildRiachoLiturgy` e a #267. O que só existiria na planilha continua BLOCKED.
- DEV publicado com SSO e MFA: sem sessão autorizada. A API QA publicada não é este SHA.

## Reexecução independente no mesmo código

O cherry-pick local bate com a árvore de `a74eccf6`. Nesta máquina, depois do ajuste do relatório:

- API Jest: 155 suítes, 1078 testes, 0 falhas.
- Web: 105 arquivos, 665 testes, 0 falhas; mais 4 testes node.
- Typecheck de api, web, db e shared: passou.
- Postgres 16 só em `127.0.0.1`, banco `idbrf_rf1_isolated`, depois apagado. `prisma migrate deploy` aplicou `20261202235900_ministry_event_rosters`. Os dois índices de escala por evento e ministério existiam.
- `rf1-escalas-oc.isolated.spec.ts`: 3 testes, 0 falhas (janeiro/2027 do Louvor, líder de módulo da Atmosfera, rascunho da ordem).
- Trilha, data de nascimento e um grupo em cada congregação foram gravados, relidos e apagados. A consulta da org A na igreja B devolveu zero.

SHA-256 desta reexecução:

```
1ec6a883fb66adfc85c1fa7510d1dacfe06f3ff7ca2b1282a8420c465e2248f5  api-full-2.log
7ba4b85179382129cadfe0d08022b5c5b6f0af55213ffbe31f7f135de0d544bc  web-full.log
982948ff9c5b3a6eb594f3be3128d410b948457b43045f7ac9dea6e570a21f32  pg-migrate.log
fc592894b163783639db35c3f0e9a6295871bcc72f6ac1bf5cedbc1ba4dac526  pg-isolated.log
```
