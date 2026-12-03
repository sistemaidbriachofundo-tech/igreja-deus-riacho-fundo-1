# Defeitos para o integrador

SHA avaliado: `c7faeb70c2f5786d5dd1b204dbcfb884541be15b`. Ambiente: API e Postgres locais descartáveis, MFA ligado. O preview não foi usado como aceite.

## CRIT-NIVER-DOIS-DIA (P1)
- Perfil: PASTOR
- Rota: /reports/birthday-notices/run
- Esperado: Pastor aniversariante recebe o aviso dos outros no mesmo dia
- Obtido: o pastor aniversariante recebe o aviso sobre a outra pessoa: destinatários 3; pastor incluído=false
- Reteste: Separar o aviso por pessoa ou manter o pastor na lista quando houver outro aniversariante.

## CRIT-NIVER-WHATSAPP (P1)
- Perfil: SECRETARIA
- Rota: /app/secretaria/aniversariantes/
- Esperado: Fluxo WhatsApp sem disparo real
- Obtido: Sandbox local, sem entrega externa. Pedidos a wa.me, API do WhatsApp ou Graph: 0. O botão Registrar no sandbox apareceu depois da confirmação do destinatário da fixture. Isso não é WhatsApp real.
- Reteste: Não marcar PASS enquanto a integração real não existir. O sandbox local permanece separado.

## CRIT-NIVER-FORJAVEL (P0)
- Perfil: SECRETARIA
- Rota: /reports/birthday-whatsapp
- Esperado: Destinatário sintético não é forjável fora da fixture
- Obtido: id prefixado que não está na fixture fechada é recusado: HTTP 201; nome Pessoa Nao Cadastrada; entrega false
- Reteste: Recusar personId fora da lista fechada, sem consultar o cadastro e sem ambiente de QA explícito.

## CRIT-MAPA-GEOCODIGO-REAL (P0)
- Perfil: SECRETARIA
- Rota: /reports/membership-map
- Esperado: Geocódigo do endereço, não o centro da região
- Obtido: um provedor real devolveu coordenada do endereço: Geocódigo real não executado. Adaptador local-synthetic; provedor blocked; pontos de RA 0; pontos artificiais 4. Offset de hash não é geocódigo.
- Reteste: Só aprovar com um provedor de geocódigo e coordenada do endereço. Não aprovar sandbox local nem offset de hash.

## CRIT-MAPA-REGEX (P0)
- Perfil: SECRETARIA
- Rota: /reports/membership-map
- Esperado: Regex textual não classifica endereço real como fixture
- Obtido: endereço com a palavra Exemplo, sem proveniência de fixture, não vira ponto: ponto -15.89398,-48.00607 região 17 precisão synthetic-address | condomínio e texto QA também ficam sem ponto artificial: condomínio ponto; QA ponto
- Reteste: Não inferir sintético por exemplo|qa. Não exibir offset de hash como geocódigo real.

## CRIT-TRILHAS-MUTACAO (P0)
- Perfil: SECRETARIA
- Rota: /discipleship/tracks
- Esperado: Mutação de trilha só nas operações necessárias
- Obtido: secretaria não cria trilha, etapa nem mentor por um papel genérico: POST trilha 201; POST etapa 201; PATCH etapa 200; POST mentor 201; abertos postTrack,postStage,patchStage,postMentor
- Reteste: Documentar POST/PATCH por operação. Não usar LEAD_ROLES em todas as mutações.

## O que não está aprovado
- Aceite publicado: não. Esta rodada é local, com Postgres descartável e contas @example.test.
- MFA e SSO não foram desligados. Nenhum banco de HML ou produção foi usado.
- PNG, HTTP 200 e o preview da Vercel não entram como aprovação.
- A API QA publicada e o DEV com SSO continuam sem sessão autorizada.
