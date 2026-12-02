# Revisão corretiva da issue 326

Rodada de 2026-12-02. A matriz não é reconstruída a partir de nomes de captura. PASS só entra quando um teste afirma o estado. O web publicado respondeu 302 para o SSO da Vercel; a proteção e o MFA não foram desligados. Nada foi promovido para HML ou produção.

| Resultado | Casos |
| --- | ---: |
| PASS | 6 |
| FAIL | 0 |
| BLOCKED | 4 |
| NOT_RUN | 7 |
| Total | 17 |

Aprovação entre os casos que chegaram a uma asserção: 6 de 6. Isso não é prontidão do produto. Quatro bloqueios de acesso ou de aparelho e sete jornadas sem sessão publicada continuam abertos.

## O que mudou

- Convidado sem papel interno deixa de cair na tela de acesso negado em `/app/` e segue para `/app/convidado/`, sem secretaria, tesouraria ou pessoas.
- `/app/servir/atmosfera/` monta a escala com o mesmo painel de Louvor, em vez de permanecer em “Abrindo escalas de Atmosfera”.
- O atalho de Louvor sai do menu quando a lista autorizada do líder é só Atmosfera.
- A contagem de confirmações pendentes do líder filtra o ministério do grant. Secretaria, pastor e administração seguem no total da congregação.
- `/agenda/` e `/quem-somos/` passam a levar às âncoras da home. O menu público continua em `/#agenda` e `/#quem-somos`.

## O que ficou de fora

Jornadas de sino, secretaria, financeiro, escala de janeiro/2027, Minha escala com massa nova, editor/publicador e pagamento sandbox não rodaram. Não houve gravação no banco, pagamento nem notificação real.
