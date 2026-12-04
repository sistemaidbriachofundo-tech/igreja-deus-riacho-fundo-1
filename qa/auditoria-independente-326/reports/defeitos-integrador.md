# Defeitos para o integrador

SHA avaliado: `e0c7e415883e290b360b6424ea4b5e9c17e431fe`. Ambiente: API e Postgres locais descartáveis, MFA ligado.

## CRIT-NIVER-AVISO (P1)
- Perfil: SECRETARIA
- Rota: /reports/birthday-notices/run
- Esperado: Aviso interno a pastor, secretaria e líder
- Obtido: a audiência de hoje inclui o pastor e o outro aniversariante: HTTP 200; pastor demoPersonPastor01; outro demoPersonMembro01 | secretaria que não aniversaria recebe o aviso dos dois: HTTP 201 {"skipped":false,"reason":null,"hour":"00:00","date":"2026-12-04","created":0,"title":"Há aniversariantes hoje na congregação.","deviceDeliveries":0}; avisos 0; assuntos da secretaria 0; papéis ; hora publicação HTTP 201 revisão 201 A coluna birth_date ficou 1990-12-03, dia civil anterior a 4 de dezembro.
- Reteste: Repetir os dois aniversariantes no mesmo dia.

## CRIT-NIVER-DOIS-DIA (P1)
- Perfil: PASTOR
- Rota: /reports/birthday-notices/run
- Esperado: Pastor recebe só o outro aniversariante, não a si
- Obtido: o pastor aniversariante recebe o aviso sobre a outra pessoa e não sobre si: destinatários 0; assuntos do pastor nenhum | a secretaria continua recebendo: secretaria=false; assuntos 0
- Reteste: Repetir os dois aniversariantes e a tabela birthday_notice_subjects.

## CRIT-GRUPO-RETORNO (P1)
- Perfil: MEMBRO
- Rota: /login/?grupo=
- Esperado: O login devolve a pessoa ao grupo
- Obtido: depois de entrar o endereço contém o grupo: http://127.0.0.1:3000/login/?grupo=qa-legado-6
- Reteste: Repetir o retorno sem desligar o MFA das contas privilegiadas.

## RF1-CAPA (P0)
- Perfil: CONVIDADO
- Rota: /
- Esperado: Capa com a frase vetorial, faixa separada e grupos depois da agenda e dos eventos
- Obtido: a arte da frase tem 48 glifos no viewBox aprovado e aparece na fotografia: 48 paths; viewBox -35 45 12060 3740; imagens 0 | a fotografia não leva botão, link nem ao vivo: controles 0; texto UM LUGAR DE ACOLHIMENTO, FÉ E PROPÓSITO PARA VOCÊ E SUA FAMÍLIA. VENHA NOS CONHECER E CAMINHE COM UMA COMUNIDADE QUE CRESCE E SERVE JUNTA.
- Reteste: Repetir a home nos dois viewports contra o caderno aprovado.

## RF1-GRUPOS-PUBLICOS (P0)
- Perfil: CONVIDADO
- Rota: /#grupos-de-amizade
- Esperado: Atlas com uma ficha, filtros recolhíveis, sem telefone e sem endereço residencial
- Obtido: os grupos publicados carregam e a ficha é uma por vez: estado unavailable; fichas 0; nome  | anterior e próximo releem a mesma ficha: de 0; antes ; depois ; volta  | filtros recolhíveis e mapa ou ornamento estão na seção: filtros 0; marcas visuais 2 | em 390 continua uma ficha e sem estouro: fichas 0; estouro 0px
- Reteste: Repetir a navegação da ficha com o grupo sem telefone.

## RF1-LOUVOR (P0)
- Perfil: LIDER_LOUVOR
- Rota: /app/ministerios/?aba=escalas
- Esperado: Calendário de sete colunas e palco com ministro à frente, vocais ao lado e músicos atrás
- Obtido: o clique na posição abre o posto já existente: detalhes abertos 0
- Reteste: Repetir o dia com dois horários e o clique na posição.

## RF1-CONEXAO (P0)
- Perfil: PASTOR
- Rota: /app/conexao/#trilha
- Esperado: Quadro da trilha na rota da Conexão, sem a mesa da Secretaria
- Obtido: 390 não estoura: 146px
- Reteste: Repetir #trilha em 1440 e 390.

## LOUVOR-JAN2027-FUNCOES (P0)
- Perfil: LIDER_LOUVOR
- Rota: /app/servir/louvor/
- Esperado: Cada culto de janeiro/2027 recebe a equipe completa por função configurada
- Obtido: a equipe completa foi gravada e relida: API 0; banco 0
- Reteste: Repetir a geração de janeiro/2027 no mesmo SHA com a massa sintética.

## LOUVOR-JAN2027-RESPOSTA (P0)
- Perfil: LIDER_LOUVOR
- Rota: /app/servir/louvor/
- Esperado: Confirmação, recusa e substituição são individuais e persistem
- Obtido: confirmação, recusa e substituição persistiram: pendências insuficientes: 0 | o banco relê confirmação e a substituição da recusa: confirma ; recusa 
- Reteste: Repetir a geração de janeiro/2027 no mesmo SHA com a massa sintética.

## LOUVOR-JAN2027-SEM-MINISTRO (P0)
- Perfil: LIDER_LOUVOR
- Rota: /app/servir/louvor/
- Esperado: A geração não depende de o ministro montar a equipe
- Obtido: o líder gera o mês sem uma etapa do ministro: HTTP 500
- Reteste: Repetir a geração de janeiro/2027 no mesmo SHA com a massa sintética.

## LOUVOR-JAN2027-EXPORT (P0)
- Perfil: LIDER_LOUVOR
- Rota: /app/servir/louvor/
- Esperado: A escala do mês sai em PDF e em planilha
- Obtido: o PDF da escala começa com o cabeçalho de PDF e tem conteúdo: HTTP 0 bytes 0
- Reteste: Repetir a geração de janeiro/2027 no mesmo SHA com a massa sintética.

## O que não está aprovado
- Aceite publicado: não.
- MFA e SSO não foram desligados.
