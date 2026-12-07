# Defeitos para o integrador

SHA avaliado: `759f2db5d403d5c5e47da20ab02c9538d65310c3`. Ambiente: API e Postgres locais descartáveis, MFA ligado. O preview não foi usado como aceite.

## CRIT-NIVER-AVISO (P1)
- Perfil: SECRETARIA
- Rota: /reports/birthday-notices/run
- Esperado: Aviso interno a pastor, secretaria e líder
- Obtido: a audiência de hoje inclui o pastor e o outro aniversariante: HTTP 200; pastor demoPersonPastor01; outro demoPersonMembro01 | secretaria que não aniversaria recebe o aviso dos dois: HTTP 201 {"skipped":false,"reason":null,"hour":"00:00","date":"2026-12-04","created":0,"title":"Há aniversariantes hoje na congregação.","deviceDeliveries":0}; avisos 0; assuntos da secretaria 0; papéis ; hora publicação HTTP 201 revisão 201
- Reteste: Repetir os dois aniversariantes no mesmo dia.

## CRIT-NIVER-DOIS-DIA (P1)
- Perfil: PASTOR
- Rota: /reports/birthday-notices/run
- Esperado: Pastor recebe só o outro aniversariante, não a si
- Obtido: o pastor aniversariante recebe o aviso sobre a outra pessoa e não sobre si: destinatários 0; assuntos do pastor nenhum | a secretaria continua recebendo: secretaria=false; assuntos 0
- Reteste: Repetir os dois aniversariantes e a tabela birthday_notice_subjects.

## CRIT-LEGADO-PT (P1)
- Perfil: LIDER_LOUVOR
- Rota: /rosters/:id/pdf
- Esperado: Funções e culto em português no banco, no PDF e no Excel
- Obtido: Exceção local: A tela não entregou o Excel e o importador solto do Node não constrói o Workbook.
- Reteste: Repetir quando a dependência local existir, sem desligar MFA.

## RETESTE-LOUVOR-5X (P0)
- Perfil: MEMBRO
- Rota: /app/servir/meu-espaco/ e /rosters/assignments/:id/confirm
- Esperado: Cinco respostas isoladas de Louvor, com persistência e sem regravação
- Obtido: passagem 1 grava uma vez e a repetição devolve o estado: clique em Confirmar presença; HTTP 201/201; updatedAt 2026-12-04T07:35:13.155Z; auditoria 1->2; histórico 1->2 | passagem 2 grava uma vez e a repetição devolve o estado: clique em Confirmar presença; HTTP 201/201; updatedAt 2026-12-04T07:35:16.237Z; auditoria 1->2; histórico 1->2 | passagem 3 grava uma vez e a repetição devolve o estado: clique em Confirmar presença; HTTP 201/201; updatedAt 2026-12-04T07:35:19.168Z; auditoria 1->2; histórico 1->2 | passagem 4 grava uma vez e a repetição devolve o estado: clique em Confirmar presença; HTTP 201/201; updatedAt 2026-12-04T07:35:22.117Z; auditoria 1->2; histórico 1->2 | passagem 5 grava uma
- Reteste: Repetir cinco atribuições novas, cada uma confirmada duas vezes, e reler o banco.

## O que não está aprovado
- Aceite publicado: não. Esta rodada é local, com Postgres descartável e contas @example.test.
- MFA e SSO não foram desligados. Nenhum banco de HML ou produção foi usado.
- A rota da tela de Louvor regrava o aceite. A rota /assignments, alterada no SHA, não regrava.
