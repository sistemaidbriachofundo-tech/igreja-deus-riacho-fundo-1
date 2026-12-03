# Auditoria visual #368

Base conferida: `a3a11f60b336020449a62db738600ea31c7d172b` (`dev/fechamento-20261202`).
Esta branch só acrescenta correções visuais. Não publica HML, produção, `main` nem alias. Não usa banco compartilhado.

## O que é publicado e o que é local

| Superfície | O que foi visto | O que isso prova |
| --- | --- | --- |
| Web oficial `id-riacho1-web-hml-git-0d6b26-…vercel.app` | HTTP 302 para o SSO da Vercel | A página publicada não foi fotografada. Sessão protegida continua bloqueada. |
| API QA `id-riacho1-api-qa.vercel.app` | `GET /meta` com `sourceSha=a3a11f60…` e `GET /ready` com `commit=a3a11f60b336`, `mfaBlocking=true` | Só leitura de saúde. Nenhum login foi tentado. Não é prova visual do site. |
| `http://127.0.0.1:3000` | Capturas desta branch, com API sintética em `127.0.0.1:4010` e pessoas `@example.test` | Experiência local. Não é o DEV oficial. |

O círculo “N” no canto das capturas autenticadas é o indicador do Next em desenvolvimento. Não faz parte do produto.

## Correções

| ID | Severidade | Onde | Antes | Depois |
| --- | --- | --- | --- | --- |
| VIS-01 | P1 | Cabeçalho público em 360 px | O nome “Igreja de Deus / Riacho Fundo I” sumia quando o botão Assistir estava na barra. O alvo da marca ficava em 36 px. | O nome permanece visível, em 12 px e 10 px, com alvo de 44 px. Login vira ícone com o nome acessível. Menu abre sem estourar a largura. |
| VIS-02 | P1 | Cabeçalho público em 390 px | O nome caía para 9,5 px por uma regra antiga do portal. | O nome fica em 12 px / 10 px. Desktop 1440 permanece com a barra de uma linha e o texto Login. |
| VIS-03 | P1 | Rodapé público | Links de 22 px de altura. | Altura mínima de 44 px. |
| VIS-04 | P1 | Convidado, Grupos de Amizade, 360 px | O botão Atualizar cobria a palavra “Amizade”. | O aviso e o botão ficam em linhas separadas, sem sobreposição. |
| VIS-05 | P1 | Barra interna até 420 px | O logo repetido cortava o nome da seção (“Aniversa…”, “Minha ár…”). | O logo sai da barra estreita. “Aniversariantes” e “Minha área” aparecem inteiros. O logo continua na gaveta. |
| VIS-06 | P1 | Aniversariantes | O botão dizia “Fixture identificada”. | O rótulo passou a “Exemplo fictício”. O identificador técnico `qa_birthday_` permanece só no dado. |

Não houve P0 visual: nenhuma tela ficou ilegível por completo nem estourou a página inteira nos cortes medidos (1440, 768, 390 e 360 no público; 1440 e 360 nas rotas autenticadas, com 768 e 390 na mesa de cada perfil).

## Fora desta correção

A decisão de 03/12 tira o WhatsApp do canal oficial. A mesa de aniversário ainda mostra ícone, filtro “WhatsApp desativado” e “Registrar no sandbox”. Isso fica na frente #367. Esta auditoria não muda regra, permissão nem envio.

As mensagens “recurso não encontrado na API de homologação” e “404” nas capturas autenticadas são o limite da API sintética local, que não simula tesouraria, Louvor, mídia nem o cadastro real. Não são falha do DEV publicado.

## Índice por perfil

Ambiente das linhas autenticadas: localhost, sessão sintética, SHA desta branch. Estado “erro” significa que a rota respondeu 404 na API local.

| Perfil | Rotas vistas | 1440 | 360 | Estado |
| --- | --- | --- | --- | --- |
| Público | `/`, `/quem-somos/`, `/agenda/`, `/a-igreja/`, `/eventos/`, `/eventos/inscricao/` | sem overflow | nome restaurado; menu abre | conteúdo institucional |
| Login / cadastro / senha / ativação | `/login/`, `/cadastro/`, `/recuperar-senha/`, `/ativar-acesso/` | cabe no quadro | cabe no quadro | painel desligado neste endereço estático; formulário visível |
| Carteirinha pública | `/validar-carteirinha/` | cabe | cabe | “não localizada” sem token na URL |
| Administração | `/app/` e módulos de secretaria, pastoral, tesouraria, Atmosfera, Louvor, ministérios, eventos, mídia, acessos, editorial, conta, governança, conexão | sem overflow | sem overflow; gaveta abre | mesa com dados parciais; módulos dependentes da API em erro local |
| Pastoral | `/app/`, ordem não foi a mesa do pastor; aniversariantes e orações | mesa | mesa e aniversariantes | aniversariantes em erro de API local |
| Secretaria | mesa, pessoas, aniversariantes | mesa | pessoas e aniversariantes | erro de API local, rótulo de exemplo corrigido |
| Tesouraria | mesa e `/app/tesouraria/` | mesa | lançamentos e abas | erro de API local, sem valor exibido |
| Liderança | mesa, Atmosfera, ministérios | mesa | Atmosfera e ministérios | lista vazia ou erro local |
| Louvor | `/app/servir/louvor/` com admin | — | cabe | “ordem da função inválida” da API local, não da massa de 34 pessoas |
| Editor | `/app/`, `/app/site/`, `/app/editorial/` | mesa | mídia | passos Editar, rascunho, prévia e publicação restrita visíveis; gravação 404 local |
| Membro | `/app/`, eventos, conta, pedir oração | sem overflow | escala “Culto de teste” e ação de 44 px | conteúdo sintético da escala |
| Convidado | `/app/` redireciona para `/app/convidado/`; eventos | área própria | aviso de grupos sem corte | acesso administrativo não abre |

768 e 390 foram medidos na mesa de cada perfil autenticado e em todas as rotas públicas. Nenhuma estourou a largura da página.

## O que não foi aceito

Isto não é aceite para o bispo Bruno, não libera HML e não substitui sessão autorizada no DEV publicado. Push real em dispositivo continua na frente #367 e não foi provado aqui.
