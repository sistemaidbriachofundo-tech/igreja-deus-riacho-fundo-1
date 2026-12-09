# Correção da #379 — Secretaria não contém Conexão

Fonte lida em `d721954b`. A linguagem visual aprovada vale como densidade, tipografia, alinhamento, componentes, estados e responsividade das telas que já existem. Não autoriza a #374, não move seção, não cria aba, não rebatiza menu e não altera RBAC, rota, API nem banco.

O acesso de um perfil a mais de uma área não junta essas áreas no mesmo módulo. A secretaria pode abrir Conexão e Trilhas porque o papel dela já entra nessa rota. Isso não coloca a trilha, os discipuladores nem os grupos dentro de `/app/secretaria/`.

## Secretaria

Rota: `/app/secretaria/`. Menu renderizado em `AppShell`, grupo Secretaria:

| Item | Rota | Seção |
| --- | --- | --- |
| Visão do grupo | `/app/secretaria/` | `resumo` |
| Pessoas | `/app/secretaria/pessoas/` | `pessoas`, secretaria e administração |
| Mapa da Membresia | `/app/secretaria/pessoas/mapa/` | `mapa`, secretaria e administração |
| Admissões | `/app/secretaria/admissoes/` | `admissoes` |
| Aniversariantes | `/app/secretaria/aniversariantes/` | `aniversariantes` |
| Carteirinhas | `/app/membros/carteirinha/` | rota própria, aninhada no grupo quando o menu de credencial existe |

Pessoas e mapa só entram nesse grupo para `SECRETARIA` e `PLATFORM_ADMIN`. Admissões e aniversariantes seguem o grupo. Carteirinha de membro continua a consulta da própria credencial. Nenhuma dessas rotas recebe aba de trilha, discipulador ou grupo.

## Conexão e Trilhas

Rota própria: `/app/conexao/`. Menu próprio, não filho de Secretaria. Âncoras já renderizadas:

| Item | Âncora |
| --- | --- |
| Trilha da Conexão | `#trilha` |
| Grupos de Amizade | `#grupos` |
| Pedidos de entrada | `#pedidos` |

Papéis do menu: `PLATFORM_ADMIN`, `PASTOR`, `LIDER_MINISTERIO` e `SECRETARIA`, com `canManageConnection`. O cadastro de grupo continua com a liderança. A secretaria não ganha ação de criar grupo se a API não conceder. O acompanhamento mostra discipulador, não o rótulo Mentor.

## Grupos de Amizade fora do módulo da secretaria

| Quem | Onde já está |
| --- | --- |
| Público | portal, lista publicada sem telefone |
| Convidado | `/app/convidado/` e `/app/convidado/#grupos-de-amizade` |
| Membro | `/app/#grupos-de-amizade` |
| Gestão | `/app/conexao/#grupos` e `/app/conexao/#pedidos` |

## Demais telas, sem mudar de lugar

| Área | Rota atual | Menu |
| --- | --- | --- |
| Louvor | `/app/servir/louvor/` | Louvor |
| Atmosfera | `/app/servir/atmosfera/` | Atmosfera |
| Tesouraria | `/app/tesouraria/` | Tesouraria. O menu de caixa é `TESOURARIA` e `PLATFORM_ADMIN`. Pastor entra nas aprovações que a API já permite. |
| Membro | `/app/servir/meu-espaco/` | Meu Espaço |

Cada polimento futuro registra de novo a rota, o menu, as ações e as permissões dessa tela e mostra o antes e o depois. Nenhuma tela foi alterada nesta correção.
