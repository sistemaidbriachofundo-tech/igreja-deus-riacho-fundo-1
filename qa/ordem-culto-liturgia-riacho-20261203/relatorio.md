# Liturgia de Riacho — paridade com a fonte recuperada

Delta sobre o PR #349. Base de integração DEV `dev/fechamento-20261202` permanece `bd40f0d95d4f26c1fe536198a6fa7119aa98029d`. Esta frente não altera comprovantes, menu, escala de evento, caixa ministerial nem regras financeiras. Não toca Kairos, HML ou produção.

Isto não é aceite e não libera HML ou produção.

## O que foi possível ler

| Fonte | Resultado |
| --- | --- |
| Issue #267 | Requisitos já aprovados: intervalo mínimo 14 dias, teto e indisponibilidade, rodízio entre meses por pessoa, sem direção e pregação no mesmo culto, rascunho antes de publicar, pastor edita e administrador só lê, revisão versionada. |
| Função `buildRiachoLiturgy` descrita pelo coordenador | Nove momentos, durações, microfones e equipes de apoio usados abaixo. |
| Repositório Kairos `gustavolmarquesg4f-dotcom/escala-voluntarios` | Esta sessão não conseguiu abrir o arquivo. A paridade segue o texto recuperado, não uma cópia byte a byte do TypeScript. |
| Planilha específica | Continua ausente. Nenhuma coluna exclusiva dela foi inventada nem declarada coberta. |

Bugs do Kairos citados na #267 não foram copiados: a prévia continua respeitando indisponibilidade, teto mensal em Brasília, histórico entre meses e a trava de direção com pregação. A geração segue só em rascunho.

## Liturgia

| # | Momento | Min | Responsável quando há pessoa elegível | Microfone sugerido | Apoio, sem nome inventado |
| --- | --- | --- | --- | --- | --- |
| 1 | Vídeo Prelúdio | 10 | Mídia | — | Intercessão posicionada |
| 2 | Louvor e Adoração | 25 | Ministro | Ministro headset | Backstage |
| 3 | Momento de Acolher | 5 | Diretor | Diretor handheld | Recepção e conexão |
| 4 | IDB News | 5 | Mídia | Avisos/Generosidade handheld | Canal Mic Diretor |
| 5 | Generosidade | 5 | Diretor | Avisos/Generosidade handheld | Ofertas, maquininhas e diaconia |
| 6 | Ministério de Louvor / Generosidade | 5 | Ministro | Ministro headset | Coleta |
| 7 | Pregação e Ministração | 40 | Pregador | Pregador handheld | Cerimonial |
| 8 | Oração pelas Famílias / Bênção Apostólica | 8 | Pregador, intercessão ou vazio, conforme a regra | Pregador handheld | Intercessão |
| 9 | Instrumental de Despedida | 5 | Só quem está em instrumental | — | Backstage, recepção, conexão e estacionamento |

Sem pessoa elegível o campo fica `A definir`. O ministro de louvor não é copiado para a despedida.

## Horário oficial e início do roteiro

| Culto | Horário oficial | Início do roteiro |
| --- | --- | --- |
| Quinta | 20:00 | 20:00 |
| Domingo de manhã | 10:00 | 09:50, prelúdio antes do culto |
| Domingo à noite | 19:00 | 19:00 |

O Modo culto, o cartão e o PDF mostram os dois relógios. Só o domingo de manhã às 10:00 antecipa o prelúdio.

## Mapa operacional

A escala publicada do horário entra no roteiro, no Modo culto e no PDF com zona, setor, posição, local, nome e status. As equipes reconhecidas são mídia, backstage, intercessão, ofertas, conexão, cerimonial, recepção e estacionamento. Posto vazio aparece como `A definir`. A consulta não seleciona telefone, WhatsApp nem contato de chegada. O PDF troca link e número por `[contato oculto]`.

## Papéis

Pastor configura, gera rascunho, edita, aprova, publica e abre revisão. Administrador lê regras, prévia, ordem, PDF e mapa. Secretaria, tesouraria, membro e líder continuam recusados na consulta e na gravação, inclusive no mapa.

## Provas locais, dados fictícios

- Domínio: nove momentos, relógios, mapa, sanitização, rodízio, teto, indisponibilidade e dupla função.
- Serviço em memória: mapa sem pedir contato; papéis negativos; revisão versionada já existente.
- PDF: domingo 09:50/10:00; quinta e noite sem antecipar; WhatsApp ausente.
- Interface: template do editor e render do roteiro fictício.
- Navegador local, 1440 e 390: roteiro e Modo culto. Nomes `Pessoa QA`, `Direção QA`, `Pregador QA` e `Recepção QA`.

Não houve Postgres isolado nem sessão do DEV publicado. E2E autenticado no ambiente publicado permanece bloqueado. Nenhum pagamento ou aviso real.

## Fora desta entrega

- Planilha ainda não localizada.
- Seed de dois meses no Neon QA.
- Código do Kairos, que não foi lido nem alterado.
