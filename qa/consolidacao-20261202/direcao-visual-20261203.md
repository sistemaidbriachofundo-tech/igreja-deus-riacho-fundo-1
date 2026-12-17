# Direção visual de 03/12 — redesign suspenso

O responsável rejeitou o visual genérico ilustrado e a reestilização global. Esta nota registra a suspensão. Não é aceite e não publica nada.

HEAD da branch no momento da suspensão: `962f3b3404723ef13b18099fd91ba474b808548d`. Ele contém a privacidade da #369 (`546566d4`) e o push da #370 (`db683efe`). Esses commits permanecem. `main`, HML, produção e o alias não foram alterados. A massa de QA não foi revertida.

## O que não entra

| Item | Onde está | Estado |
| --- | --- | --- |
| #374 fundação visual | branch isolada `dev/visual-premium-foundation-20261203`, SHA `809b97f3` | aberta, fora de `dev/fechamento-20261202` |
| #371 CRM Secretaria/Pastoral | issue, sem pull request | não mesclar |
| #372 Tesouraria/Louvor/Atmosfera/Eventos | issue, sem pull request | não mesclar |
| #373 portais e site | issue, sem pull request | não mesclar |

A #374 troca tokens do shell interno (`--shell-forest`, raio, sombra, barra) e superfícies compartilhadas em `app-shell.module.css` e `ui.module.css`. Isso é reestilização global. Fica na branch isolada até uma proposta aprovada a partir das telas reais.

Cores, fontes, logomarca, sidebar, header, hero e a hierarquia vigente não são trocados neste passo.

## O que continua

Privacidade do telefone do grupo, aviso no aplicativo e correção objetiva de overflow ou alvo de toque não dependem do redesign. A migração `20261203193000_app_notices` continua só no repositório. Não foi aplicada em banco compartilhado.

## Revisão separada da #375

A #375 (`4dff6487`, branch `cursor/auditoria-visual-perfis-f3d5`) não está nesta branch. O diff não troca paleta, hero nem a marca. Ele trata overflow e leitura no celular:

- Em 360 px o nome “Igreja de Deus / Riacho Fundo I” deixa de ser escondido. O Login vira só ícone, com o texto preservado para leitor de tela, e o alvo fica em 44 px.
- Em 390 e 480 px o nome deixa de cair para 9,5 px e 7 px e passa a 12 px e 10 px. O hero e o desktop 1440 não mudam de composição.
- O rodapé público ganha altura mínima de 44 px nos links.
- No convidado, o aviso com “Atualizar” deixa de cobrir “Grupos de Amizade”.
- Até 420 px a barra interna esconde o logo repetido para o título da seção aparecer.
- O rótulo “Fixture identificada” passa a “Exemplo fictício”.

A base da #375 ainda é `a3a11f60`. A branch DEV já avançou com #369 e #370, e as duas editam `BirthdaysDesk.tsx`. Por isso a #375 não foi aplicada aqui. Ela pode entrar depois, sozinha, sem a #374.

As capturas reais de antes e depois dessa correção estão na própria #375. Não são o DEV publicado. O web oficial continua no SSO.

## Pilotos para aprovação, sem desenho novo

Nenhuma tela abaixo foi redesenhada. O “depois” só existe onde a #375 já fotografou a correção de overflow. Tesouraria, Louvor e o portal autenticado não ganham métrica, gráfico nem molde administrativo.

| Piloto | Rota atual | Problema observado | Proposta cirúrgica | Estado |
| --- | --- | --- | --- | --- |
| Nome no celular | `/` | Em 360 px o nome da igreja some para caber Assistir e Login | Manter hero, cores e logo. Só devolver o nome e o alvo de 44 px, como na #375 | Aguardando revisão separada |
| Grupos do convidado | `/app/convidado/#grupos-de-amizade` | O aviso com Atualizar cobre o título | O aviso e o botão ficam na mesma linha, sem cobrir o texto | Aguardando revisão separada |
| Conexão | `/app/conexao/` | A mesa já mostra pessoas e discipuladores. Um CRM com indicadores novos mudaria a hierarquia | Não desenhar. Se houver piloto, a ação de matricular continua a primeira, com a mesma mesa | Sem proposta visual |
| Tesouraria | `/app/tesouraria/` | Sem captura autenticada do DEV publicado | Não inventar saldo, gráfico ou lista nova | Sem proposta visual |
| Louvor e Atmosfera | `/app/servir/louvor/` e `/app/servir/atmosfera/` | A mesa por função já está no produto. Um tabuleiro novo seria outro layout | Não desenhar. A simulação e as funções permanecem | Sem proposta visual |
| Membro | `/app/` | A home do membro já abre pela escala | Não trocar cards, hero interno nem a ordem | Sem proposta visual |

O DEV publicado não foi substituído. A publicação deste HEAD não faz parte desta nota.
