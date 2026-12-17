# Plano de API e massa QA — 04/12

Frontend em espera. Este passo não altera `apps/web`. Nada foi publicado. Nenhuma massa foi gravada no Neon de QA nem em produção.

## Louvor

Não há `DATABASE_URL` neste ambiente. O ramo `br-twilight-bonus-b6moawk7` do projeto `flat-tree-17047178`, database `idriacho1_hml`, não foi contactado e nada foi gravado. A simulação real fica no SQL `scripts/qa/repair-demo-ministry-01.sql`: a leitura lista contagens e, na transação, os IDs saem das tabelas temporárias. Só entra rascunho de `demoMinistry01` entre 2026-12-01 e 2027-02-01 sem nenhuma designação e sem convite. O arquivo termina em `ROLLBACK`.

`prepare-louvor` de `demoMinistry01` usa o mesmo recorte. Outro mês, escala publicada e rascunho com histórico não são regravados. O exemplo seco de 13 rascunhos continua em 91 vagas, mas esse número não saiu do banco.

## Carteirinha

A leitura autenticada devolve `baptismDate` e `officeLabel` quando a data de batismo e o cargo já estão gravados. O PDF autenticado imprime esses campos. `GET /credentials/verify/:token` não devolve batismo, cargo nem token opaco.

## Mapa

A resposta do mapa traz `placement.kind = administrative-region`, `approximate: true` e `individualCoordinates: 0`. Cada região listada também marca `precision: administrative-region`. O ponto continua sendo o centro oficial da região, não uma casa.

A proposta ainda sem execução é `planDemonstrativeRegionAddresses`: somente pessoa com e-mail `@example.test` e endereço vazio recebe `Região demonstrativa sem casa, {nome oficial da RA}`, revezando as 35 regiões. As 125 regiões demonstrativas já gravadas não são reescritas. Pessoa sem o e-mail sintético não entra.

## Aniversário, Conexão, eventos, ministérios e tesouraria

O mês e o dia do aniversário passam a ser lidos em UTC, no mesmo calendário da coluna `birth_date`. A rodada de 4 de dezembro criou zero avisos porque a massa estava em 3 de dezembro e o dia civil da execução era 4. Não houve novo aviso nem mensagem.

Ainda sem execução no banco compartilhado:

- vínculo novo só em `@example.test`, sem renomear quem já existe e sem apagar histórico;
- `birthDate` novo só onde o campo está nulo;
- lançamento sintético de tesouraria precisa fechar débito e crédito na própria partida, sem criar conciliação e sem transformar entradas menos despesas em saldo de caixa.
