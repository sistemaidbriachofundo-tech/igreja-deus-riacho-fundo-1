# Prontidão da reunião de 04/12/2026

Base lida e testada: `dcc0a40e8ffff2af32bcc3f4f44a8c24f0923c8c`, branch `dev/fechamento-20261202`. Este relatório não altera `main`, HML, produção, alias, Neon nem a migração já aplicada. Não republica senha, token, hash nem segredo. A direção visual da #379, com a errata que separa Secretaria de Conexão, continua como referência de densidade. A #374 não entra. Nenhuma tela foi reconstruída nesta auditoria.

## Veredito

O SHA publicado na API QA responde e o painel atual abre as jornadas da reunião. A apresentação usa a massa que o coordenador já deixou no QA, não o seed local. MFA bloqueante permanece ligado na API QA. SSO institucional continua não live, como o contrato já declara. Push, banco, Pix e e-mail reais não foram exercitados e não devem ser apresentados como operação real.

## O que a API QA confirmou, só leitura

`GET https://id-riacho1-api-qa.vercel.app/ready` em 03/12/2026:

| Campo | Valor |
| --- | --- |
| commit | `dcc0a40e8fff` |
| sourceSha | `dcc0a40e8ffff2af32bcc3f4f44a8c24f0923c8c` |
| database | ok |
| authState | prisma |
| mfaBlocking | true |
| stage | non-production |

`/auth/me`, `/credentials/me` e `/audit-logs` sem sessão: 401. `GET /auth/oidc/authorize`: `liveIdp=false`, `status=not_live`. A migração `20261203193000_app_notices` tem SHA-256 `2e63d2ad6560e755a768df671ef7249b447fdf321043c5a47ad3209370ce800c`, o mesmo checksum já aplicado no QA. Não foi reaplicada lá.

`GET /public/events` devolve 7 eventos futuros, de 05/12/2026 a 16/01/2027, com local de cenário de QA ou sala de teste. Não há e-mail, telefone, CPF nem chave Pix no JSON. A palavra Pix aparece só no texto de pagamento fictício. Ministérios públicos: atmosfera, adolescentes, homens, jovens e mulheres. Louvor não está nessa lista pública.

O alias web do deploy `dpl_HHMVMhPQppmLybeuYy6Meu7j1mJj` não foi aberto daqui. O coordenador é quem confirma o endereço DEV. Esta auditoria não fez novo deploy.

## Regressão neste SHA

Postgres 16 local e descartável, usuário de CI, bancos `idbrf` e `idbrf_rf1_isolated`. Nenhum host remoto.

| Suíte | Resultado |
| --- | --- |
| `@idbrf/shared` | 135 passaram |
| `@idbrf/web` vitest | 108 arquivos, 682 passaram |
| `@idbrf/web` node | 2 arquivos, 0 falhas |
| `@idbrf/api` jest | 158 suítes passaram, 2 puladas; 1097 passaram, 5 pulados |
| `@idbrf/db` com `RUN_PG_INTEGRATION=1` depois do seed local | 5 passaram |
| `scripts/hml/hml-guard.test.mjs` e `seed-hml.test.mjs` | 17 passaram |
| `rf1-escalas-oc.isolated` em `idbrf_rf1_isolated` | 3 passaram |
| `npm run typecheck` | passou |

A prova isolada de Louvor e ordem de culto gravou só no banco `idbrf_rf1_isolated` e apagou as tabelas desse banco antes de rodar. Gerou janeiro/2027 com 34 integrantes sintéticos, 14 cultos e 7 posições por culto, salvou rascunho, publicou, confirmou e recusou, e gravou uma ordem de culto fictícia aprovada pelo pastor sem promover etiqueta a papel. Não enviou e-mail nem WhatsApp.

## Louvor: 7 funções, 34 integrantes, 34 de 95 janelas

São três números diferentes.

- O catálogo tem 7 funções: ministro de louvor, bateria, guitarra, baixo, teclado, violão e back vocal. Há rótulos extras de voz no dicionário. A vaga sem habilitado permanece aberta. Quem não tem a função não entra. O ministro sem cargo de liderança não gera o mês.
- A prova isolada usa 34 voluntários sintéticos, não 34 funções.
- A contagem do coordenador no QA, 34 de 95 janelas, é cobertura já gravada. Não sortear de novo esse mês na reunião. Sortear de novo regrava rascunho e pode mexer em escala já publicada.

No painel, a rota é `/app/servir/louvor/`. A ação visível é "Gerar escala do mês". Na reunião, abrir o mês que já está no QA e mostrar função, pessoa e situação. Recalcular ou publicar só se o responsável pedir e o mês ainda for rascunho.

## Roteiro por perfil

As contas do QA saem do procedimento de acesso autorizado do responsável. Este arquivo não traz senha. No QA, papel privilegiado passa pelo segundo fator: `mfaBlocking` está true. Membro e convidado são os papéis isentos desse bloqueio. Não desligar MFA nem SSO para a demo.

O seed local usa e-mails `*.demo@example.test` e serve só para a regressão. Ele tem 12 pessoas, 6 ministérios, 0 escalas e 1 lançamento. Não é a massa da reunião. A massa da reunião é a que o coordenador já descreveu no QA: 1057 pessoas, 957 vínculos de membresia, 9 ministérios, 349 vínculos de ministério, 402 escalas, 802 atribuições, 59 eventos, 186 inscrições, 158 lançamentos, 14 aniversariantes de dezembro (4 em 04/12), 5 pedidos de oração, 4 grupos públicos e 2 privados, 25 ordens de culto e 10 pedidos de grupo. Esses totais privados não foram relidos daqui, porque a leitura exigiria sessão no QA.

| Perfil | Onde abrir | O que mostrar | O que não fazer |
| --- | --- | --- | --- |
| Público | `/`, `/#agenda`, `/#grupos-de-amizade` | Nome da igreja, próximo culto, 7 eventos futuros, grupos publicados sem telefone | Não tratar texto de Pix de teste como cobrança |
| Convidado | `/app/convidado/` e `/app/convidado/#grupos-de-amizade` | Pedido de participação em grupo público. O pedido fica pendente | Sem conta de convidado no seed local. Usar a conta sintética já criada no QA. Não transformar convidado em membro |
| Membro | `/app/` e `/app/servir/meu-espaco/` | Próxima escala, confirmar ou recusar, carteirinha em `/app/minha-conta/carteirinha/` | O QR leva só o token opaco. A validação pública é `/validar-carteirinha/` |
| Secretaria | `/app/secretaria/` | Pessoas, mapa, admissões, aniversariantes e carteirinhas | Conexão não fica dentro deste menu. A secretaria acompanha a trilha em `/app/conexao/` e não cadastra grupo |
| Pastor | `/app/pastoral/ordem-de-culto/`, orações, cuidado | Ordens já existentes e pedidos de oração fictícios | Não gerar outro mês se as 25 ordens já estão no QA |
| Líder de Louvor | `/app/servir/louvor/` | Mês já preparado, 7 funções, vaga aberta quando falta habilitado | Não sortear por cima das 34/95 janelas |
| Líder de outro ministério | o próprio ministério | Escala só do próprio módulo | `GET /small-groups` responde 403 para líder que não é da Conexão |
| Conexão | `/app/conexao/#trilha`, `#grupos`, `#pedidos` | Trilha, grupos e pedidos. O cadastro de grupo fica com a liderança | Não mover essa área para Secretaria |
| Tesouraria | `/app/tesouraria/` | Posição, extrato e contas demonstrativas | `liveBankApis` local é false. Não lançar despesa real nem importar extrato de banco real |
| Administração | `/app/acessos/` e `/app/relatorios/` | Contas e relatórios no escopo do papel | Não convidar pessoa real e não publicar site a partir da reunião |

## Demonstrável e integração externa

Demonstrável no modo QA, com a massa sintética já carregada:

- login com MFA bloqueante para papel privilegiado
- Louvor, escala e regras, desde que se use o mês já gravado
- admissão, aniversariantes e carteirinha com QR opaco
- ordem de culto
- discipulado e grupos, com telefone oculto sem consentimento
- caixa e relatórios sobre lançamentos fictícios
- eventos publicados e inscrição de demonstração
- portal, membro e convidado
- central de avisos no aplicativo, com a tabela `app_notices` já criada no QA
- consentimento em `/channels/consents/me`

Ainda não verificado como operação real, e por isso fora do roteiro:

- Web Push em aparelho. Só um dispositivo de teste, com opt-in e endpoint autorizado. Sem `ROSTER_PUSH_ENABLED` e sem as chaves VAPID, o aviso fica no aplicativo. O payload da tela bloqueada é só "ID Riacho 1" e "Você tem um aviso no aplicativo."
- Pix, Mercado Pago, banco e OFX de instituição real. O texto público fala em Pix de teste. Não confirmar pagamento real.
- SMTP e e-mail a destinatário real.
- OIDC. A rota existe e responde `not_live`. Isso não é um desligamento feito nesta auditoria.
- Geocodificação externa. O mapa de grupo usa o ponto da região, não a casa do membro.

## Lacuna de massa, sem aplicar

Não falta massa no QA para o roteiro acima, segundo a contagem do coordenador e a lista pública de 7 eventos. Se, na hora, faltar um convidado sintético, o acréscimo isolado é uma pessoa nova com e-mail `@example.test`, papel `CONVIDADO`, sem senha neste repositório e sem update em `rosters`, `roster_assignments` ou usuários já publicados. Não rodar esse acréscimo daqui. Não usar `scripts/hml/presentation/seed-hml.mjs` contra o Neon nesta auditoria.

## Evidência visual

As capturas são do `next dev` local deste SHA, com `NEXT_PUBLIC_HML_ENABLED=true` e a API local. Esse interruptor é o mesmo que abre o painel no preview DEV. O Postgres local não tem a massa do QA, então Louvor aparece sem escala, a tesouraria mostra saldo zero e conta "Banco (demo)", e a ordem de culto propõe 13 rascunhos de dezembro que não são as 25 ordens do QA. A carteirinha do membro sintético mostra situação ativa e QR. Secretaria, Conexão e Pastoral permanecem em menus separados.

Arquivos em `/opt/cursor/artifacts/auditoria-0412/`: `publico-1440.png`, `publico-390.png`, `secretaria-1440.png`, `secretaria-390.png`, `louvor-1440.png`, `louvor-390.png`, `caixa-1440.png`, `ordem-1440.png`, `conexao-1440.png`, `membro-1440.png`, `membro-390.png`, `carteirinha-membro-390.png`, `admissoes-1440.png`, `aniversario-1440.png`, `relatorios-1440.png`, `eventos-gestao-1440.png`, `acessos-1440.png`, `validar-1440.png`, `login-1440.png`.

## Pendências

- Confirmar o alias web do deploy já iniciado. Não redeployar este SHA.
- Entrar no QA com o segundo fator do responsável. Esta sessão não fez login no QA.
- Não sortear Louvor de novo e não gerar outra ordem de culto se o mês da reunião já estiver gravado.
- Não apresentar push, pagamento, banco, e-mail ou SSO como prontos.
- O polimento visual da #379 continua fora deste commit. O que se apresenta é o produto atual, com a errata de módulos.
