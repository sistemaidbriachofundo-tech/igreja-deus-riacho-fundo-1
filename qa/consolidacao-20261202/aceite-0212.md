# Bloqueio de aceite — 02/12 17h42

Isto não fecha o gate e não libera HML ou produção. As mudanças já consolidadas foram preservadas.

| Item | Resultado | O que foi feito |
| --- | --- | --- |
| Navegação em acordeão | PASS local | O grupo da rota ativa abre; os outros começam fechados. Abrir um grupo fecha o anterior. O armazenamento local não reabre grupo inativo. |
| Comprovantes de despesa | NOT_RUN | Sem a captura do ícone. O componente não foi trocado no escuro. |
| Ordem de culto Kairos | BLOCKED | A planilha combinada com o responsável não está no repositório. Os campos não foram inventados. |
| Aniversariantes e WhatsApp | NOT_RUN | Nenhuma mensagem foi disparada e a base autorizada não foi lida. |
| Mapa de membresia | NOT_RUN | Sem geocodificação da base autorizada. Nenhum marcador foi inventado. |
| Conexões e Trilhas | NOT_RUN | O redesenho de busca e paginação não entrou neste corte. |
| Grupos de amizade | NOT_RUN | Mapa e descoberta pública não entraram neste corte. |
| Caixa do líder por ministério | NOT_RUN | O isolamento de API e banco do caixa, com dois ministérios, não foi reexecutado aqui. |
| Escala de evento do Louvor | PASS local | A atividade do ministério não aponta mais para `/app/eventos-gestao/`. O líder sem cargo de gestão não abre essa rota no shell. O sorteio por função permanece. |
| QA publicado por persona | BLOCKED | O web publicado continua no SSO. Não há sessão autorizada neste ambiente. |

Evidência local: `persona-navigation.test.tsx` e `editorial-studio.test.ts`.
