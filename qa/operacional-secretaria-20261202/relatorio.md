# DEV operacional — Secretaria, Trilhas, Grupos e mapas

Base: `dev/fechamento-20261202` em `bd40f0d95d4f26c1fe536198a6fa7119aa98029d`.
SHA desta frente: `87ef71211013c5e16890c65f0ab4789b7c8f6301`.
O corte `d4514e79` recolheu o menu e separou a escala de evento. Esta frente não reedita isso.
Ambiente: testes locais com massa sintética. Nenhum WhatsApp, e-mail, push ou pagamento foi enviado. HML, produção e `main` não foram alterados.
Aceite: não declarado.

## Requisitos

| ID | Requisito | Resultado | Evidência |
| --- | --- | --- | --- |
| CON-01 | Conexões e Trilhas deixam a listagem gigantesca e passam a busca, filtro e página de 8 | PASS local | `journey-roster.ts`, `JourneyOperations.tsx`, `ConnectionDesk.tsx`. Capturas `screenshots/trilha-1440.png` e `trilha-390.png` |
| CON-02 | Inclusão, acompanhamento e persistência continuam nos endpoints já existentes | PASS de contrato, sem banco ao vivo | Matrícula, mentor, etapa e grupo seguem `POST/PATCH` de `/discipleship` e `/small-groups`. Não houve Postgres nesta execução |
| CON-03 | Autoinscrição da trilha permanece | PASS de fonte | `ConnectionJourney.tsx` não foi alterado |
| MAP-01 | Endereço autorizado vira região administrativa; endereço ambíguo, de rua ou de outro estado não ganha ponto | PASS | `locateAdministrativeRegion` e `membership-map.spec.ts` |
| MAP-02 | O mapa não devolve casa, nome ou endereço | PASS | `buildMembershipMap` e `membership-map-access.spec.ts`: membro e outra congregação recebem 403; o JSON não traz o endereço |
| MAP-03 | Exemplo sintético não abre no lugar do cadastro e usa centro oficial de região | PASS de fonte | O seletor de exemplo continua opt-in. O padrão é o cadastro. `membership-map-demo.ts` |
| GRP-01 | Mapa do encontro autorizado na home pública, no portal do membro, no do convidado e na secretaria | PASS de fonte | `FriendshipGroupMap` em `PublishedFriendshipGroups`, `PersonaHome`, `ServingWorkspace`, `GroupRequests` e `ConnectionDesk` |
| GRP-02 | Grupo público sem localidade não recebe ponto; grupo não publicado não entra na API pública | PASS | `public-portal.service.spec.ts` |
| GRP-03 | Pedido de participação e decisão da secretaria permanecem | PASS de fonte | `GroupRequests` não mudou o fluxo de aceitar/recusar |
| ANI-01 | Aniversariantes com período, busca, contato e fixture identificada `qa_birthday_` | PASS | `birthday-roster.test.ts`. Capturas `aniversario-1440.png` e `aniversario-390.png` |
| ANI-02 | Prévia de mensagem sem abrir WhatsApp. Aviso interno segue para pastor, secretaria e líder; a pessoa não é avisada de si mesma | PASS | `BirthdaysDesk.tsx` não contém `wa.me`. `birthday-notices.service.spec.ts`: membro recebe 403 ao disparar o aviso; o retorno não cita WhatsApp, SMTP ou push |
| ANI-03 | Jornada autenticada no DEV publicado | BLOCKED | Sem sessão de SSO/MFA. As capturas são do harness local, removido antes do commit |

## Capturas

Arquivos em `qa/operacional-secretaria-20261202/screenshots/`, 1440 e 390. Nomes sintéticos. O mapa de grupos mostra a região de Riacho Fundo I e deixa "Grupo Sem Ponto" fora do mapa. O mapa da membresia avisa que o ponto é centro de região, não casa.

## Bloqueios

- Não houve releitura em Postgres da matrícula, do pedido de grupo nem do aviso de aniversário.
- O DEV publicado e o Safari físico não foram exercitados.
- A home pública só lista grupos quando o portal ao vivo está ligado e a secretaria marcou o grupo como público, com líder, horário, endereço e WhatsApp autorizados. Sem isso, a faixa continua oculta.
