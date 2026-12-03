# Correção da seção Secretaria/Conexões — issue #379

Fonte conferida: `dev/fechamento-20261202`, HEAD `d721954b`.
A proposta do chat juntou Conexão, Trilhas e Grupos dentro da Secretaria. Isso não corresponde ao produto. Esta nota substitui essa seção. O restante do contrato visual (Source Sans Pro, paleta, shell de 208 px e header de 66 px) continua. O redesign genérico da #374 não entra.

Nada aqui muda RBAC, rota, API ou banco. O acesso de um perfil a mais de uma área não junta os módulos.

## Secretaria

| | |
| --- | --- |
| Rota | `/app/secretaria/` |
| Menu renderizado | Visão geral, Pessoas, Admissões, Aniversariantes, Mapa da Membresia, Carteirinhas |
| Papéis do menu | Secretaria e administração veem Pessoas e Mapa. Admissões e Aniversariantes seguem o menu da Secretaria. Carteirinhas usa a rota própria. |
| Rotas reais | `/app/secretaria/`, `/app/secretaria/pessoas/`, `/app/secretaria/pessoas/mapa/`, `/app/secretaria/admissoes/`, `/app/secretaria/aniversariantes/`, `/app/membros/carteirinha/` |
| Ações reais | Cadastrar pessoa, Iniciar admissão, Atualizar, abrir ficha, mapa e carteirinhas. O panorama lê `/persons/secretary-overview`. |
| Fora deste módulo | Gerenciar trilhas, Matricular, Discipuladores, Novo grupo e Grupos de Amizade. |

`AppShell` marca a seção como `resumo`, `pessoas`, `admissoes`, `aniversariantes` ou `mapa`. Carteirinhas permanece em `/app/membros/carteirinha/`.

## Conexão e Trilhas

| | |
| --- | --- |
| Rota | `/app/conexao/` |
| Menu renderizado | Trilha da Conexão, Grupos de Amizade, Pedidos de entrada |
| Quem abre | Pastor, administração e secretaria da própria congregação, e a liderança do ministério Conexão. Tesouraria, membro e convidado não recebem este item. |
| Ações da trilha | Matricular. Cadastrar discipulador e configurar etapas só para pastor, administração e liderança (`canLeadGroups`). |
| Ações de grupo | Novo grupo, editar e publicar só para a mesma liderança. A secretaria vê o aviso de que o cadastro do grupo continua com a liderança. |
| Texto | Discipulador. Sem Mentor. |

A secretaria pode abrir esta rota sem que as ações passem para `/app/secretaria/`.

## Grupos de Amizade

Continuam onde já estão: seção da Conexão para quem lidera, atalho do membro em `/app/#grupos-de-amizade` e do convidado em `/app/convidado/#grupos-de-amizade`, mais o portal público. Não viram aba da Secretaria.

## Polimento aplicado

Densidade e tipografia das telas existentes, sem aba nova, sem rebatizar menu e sem mover seção.

- Título de área: até 35 px, peso 700, entrelinha 1.12, tracking −0.035 em.
- H2 23 px / 1.2. H3 18 px. Texto de tabela 14 px. Conteúdo até 1480 px.
- Cartão com raio 12 px e borda de 1 px. Botão com raio 9 px e alvo de 44 px.
- As abas da Secretaria ficam sublinhadas no próprio módulo. A aba selecionada do kit compartilhado permanece preta, com texto branco. A Conexão não recebe este CSS.
- Cores só nas semânticas já definidas (verde, azul, âmbar, roxo).
