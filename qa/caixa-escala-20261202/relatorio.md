# Caixa ministerial e escala de evento

Base: `dev/fechamento-20261202` em `bd40f0d95d4f26c1fe536198a6fa7119aa98029d`.
Entrega: `669cad84aa15a971b68976a8896cea7ce03db5a3`.
O corte `d4514e79` continua: o menu recolhido e o atalho que saiu de `/app/eventos-gestao/` não foram refeitos.
AppShell não foi alterado. HML, produção e `main` não foram alterados.
Isto não é aceite.

## Requisitos

| ID | Requisito | Resultado | Evidência |
| --- | --- | --- | --- |
| CX-01 | Líder vê saldo, entradas, despesas e extrato do próprio ministério | PASS local | `GET /ministry-scope/:id/cost-center-balance`, `financial-summary` e `financial-entries`; aba Gestão e caixa |
| CX-02 | Sem centro de custo validado o saldo fica nulo, não zero | PASS local | `ministry-cash.spec.ts` e gate: `configured: false` |
| CX-03 | Só lançamento APPROVED; estorno aprovado entra; original REVERSED fica fora; transferência e competência têm regra | PASS local | `ministry-cash.spec.ts` |
| CX-04 | Líder de outro ministério, membro e secretaria não leem o caixa; tesouraria lê; ministério ausente é 404 | PASS local | `ministry-membership-gate.service.spec.ts` |
| CX-05 | O líder não recebe o livro geral | PASS local | não há rota nova em `/ledger`; o extrato devolve data, tipo, valor e descrição sem e-mail |
| EV-01 | Escala do evento é do ministério, não a gestão do evento | PASS local | `POST/GET /rosters/by-event/:eventId?ministryId=` cria uma escala por ministério |
| EV-02 | Líder não abre inscrição, pagamento nem administração por API | PASS local | `EVENT_STAFF` sem líder; `assertEventAdministration`; teste de inscrição e pagamento |
| EV-03 | URL direta da gestão não mostra inscrição nem pagamento ao líder | PASS local | fase `ministry-scale` em `EventManagementView` |
| EV-04 | Dois ministérios não compartilham a escala; gestor vê as duas | PASS local | `event-roster-scope.spec.ts` |
| EV-05 | Sorteio individual do Louvor permanece | PASS local | `roster-louvor-kairos.spec.ts`, 6 testes; a escala de evento nasce sem vagas e sem habilitação |

## Verificação

| Verificação | Resultado |
| --- | --- |
| API: caixa, gate, eventos, relatórios, inscrições, guard de persona, Louvor | passou nos arquivos citados |
| Web: mesa, apresentação, gestão, persona, editorial | 101 testes passaram |
| Typecheck API e web | passou |
| Postgres de integração e DEV publicado | não executado |

## Telas

Prévia local sanitizada, sem sessão publicada e sem pessoa real.
Larguras 1440 e 390: `caixa-escala-1440.png` e `caixa-escala-390.png`.

## Bloqueios

- Jornada autenticada no DEV publicado: bloqueada. O web segue no SSO e esta execução não tem sessão autorizada.
- A migração `20261202235900_ministry_event_rosters` não foi aplicada em banco compartilhado.
- A taxa 5.9 entra no caixa do líder porque reduz o saldo. O relatório de custo ministerial continua sem ela.
- Secretaria continua sem leitura do caixa do ministério. A leitura financeira nova é do líder daquele ministério, da administração da plataforma e da tesouraria.
