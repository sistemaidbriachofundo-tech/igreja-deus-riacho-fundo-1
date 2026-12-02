# Ordem de culto e comprovantes — frente #348

Base DEV confirmada: `dev/fechamento-20261202` em `bd40f0d95d4f26c1fe536198a6fa7119aa98029d`. O corte `d4514e79` está nesse histórico e deixou comprovantes como NOT_RUN e a ordem de culto Kairos como BLOCKED. Esta frente não reaplica o menu nem a escala de evento, e não altera caixa ministerial nem regras financeiras compartilhadas.

Isto não é aceite do gate e não libera HML ou produção.

## Origem consultada

| Fonte | Resultado |
| --- | --- |
| Planilha combinada com o responsável | Ausente no repositório (nenhum `.xlsx`, `.xls`, `.csv` ou `.ods`). |
| Kairos `gustavolmarquesg4f-dotcom/escala-voluntarios` `server/routers/worshipOrder.ts`, citado na issue #267 | Não localizado (HTTP 404). Nenhum campo foi copiado de lá. |
| Issue #267 e o domínio já versionado (`ServiceOrder`, `ServiceOrderItem`, `ServiceOrderPolicy`, `RF1_SERVICE_ORDER_DEFAULTS`) | Especificação autorizada que já está no código. Foi usada só para confrontar o que existe. |

Lacuna explícita: a ordem das colunas e qualquer campo que exista apenas na planilha do Kairos continuam desconhecidos. Não foram inventados.

## Ordem de culto — campo, papel, persistência e publicação

| Requisito já definido no código | Esperado | Obtido nesta frente |
| --- | --- | --- |
| Título, horário, orientações e etapas | Pastor grava; administrador só lê | Mantido. Teste negativo recusa secretaria, tesouraria, membro e líder na consulta e na gravação. |
| Minutos, responsável, pessoa vinculada, microfone, equipamento e nota da etapa | Persistem no item e voltam na leitura | A gravação devolve os três textos operacionais. O roteiro passa a mostrá-los quando existem. |
| Rascunho, aprovação, publicação e revisão | Publicada não é editada; revisão volta a rascunho | Já coberto pelo serviço. Não foi reaberto. |
| Link `?culto=` | Leitura da ordem da própria congregação | O identificador válido abre o roteiro ou, se publicada, o Modo culto. Identificador ausente desta congregação mostra aviso sem repetir o valor. Caminho e valor curto são ignorados. |
| Abas Calendário, Roteiro, Integrantes, Regras e Modo culto | Operação pastoral | Mantidas. O detalhe do calendário usa o mesmo controle do painel, sem a seta nativa. |
| Colunas exclusivas da planilha Kairos | — | BLOCKED. A planilha não está no repositório nem no endereço citado. |

## Comprovantes — seta de abrir e fechar

O controle identificável é o `<summary>Comprovantes</summary>` da fila **Despesas para aprovação** e da lista de despesas. Ele desenhava a seta nativa do navegador, diferente do chevron de 44px do painel.

| Fluxo | Esperado | Obtido |
| --- | --- | --- |
| Abrir | Botão com `aria-expanded` e painel associado | O chevron do design system gira 90° e o painel aparece. |
| Fechar | O mesmo controle recolhe | O foco permanece no botão. |
| Consulta | 403, 404, rede e lista vazia continuam distintos | Mensagens anteriores preservadas. Enquanto a lista não chega, a tela diz “Consultando comprovantes…”. |
| Caixa ministerial e regras de lançamento | Fora desta frente | Não alterados. |

## Testes

- Web: controle de abertura e link de leitura.
- API em banco simulado (Prisma em memória, sem Postgres compartilhado): papéis negativos e persistência de microfone, equipamento e nota. O Postgres isolado não foi usado porque não há `DATABASE_URL` desta frente.
- E2E autenticado no DEV publicado: BLOCKED. Não há sessão autorizada neste ambiente. Nenhum pagamento, anexo real ou aviso foi enviado.

## Ambiente

Local, dados fictícios. SHA desta entrega fica no PR. HEAD de integração de partida: `bd40f0d95d4f26c1fe536198a6fa7119aa98029d`.
