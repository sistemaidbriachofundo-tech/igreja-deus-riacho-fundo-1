# Defeitos para o integrador

SHA avaliado: `299c1a58d62144fd111ec99b2c54c0f39e4eec7d`. Ambiente local isolado. Aceite publicado: não.

## CRIT-NIVER-AVISO (P1)
- Perfil: SECRETARIA
- Rota: /reports/birthday-notices/run
- Esperado: Aviso interno a pastor, secretaria e líder
- Obtido: o aviso interno foi gravado para pastor, secretaria ou líder: HTTP 201 {"skipped":false,"reason":null,"hour":"00:00","date":"2026-12-03","created":0,"title":"Há aniversariantes hoje na congregação."}; avisos 2; papéis SECRETARIA,PASTOR; hora publicação HTTP 409 revisão 201
- Reteste: Repetir a data sintética e a hora local 00:00.

## CRIT-NIVER-WHATSAPP (P1)
- Perfil: SECRETARIA
- Rota: /app/secretaria/aniversariantes/
- Esperado: Fluxo WhatsApp sem disparo real
- Obtido: o fluxo WhatsApp foi executado sem sair da igreja: WhatsApp não executado. A prévia permaneceu nesta tela. Texto: ID Riacho 1
Igreja de Deus

GOVERNANÇA MINISTERIAL

Início
Secretaria
Pessoas
Mapa da Membresia
Admissões
Aniversariantes
Carteirinhas
Ministérios
Gestão de eventos
GESTÃO E CONTEÚDO
Mídia e conteúdo
Aniversariantes
Admi | nenhuma mensagem externa foi disparada: ID Riacho 1
Igreja de Deus

GOVERNANÇA MINISTERIAL

Início
Secretaria
Pessoas
Mapa da Membresia
Admissões
Aniversariantes
C
- Reteste: Não marcar PASS enquanto o fluxo WhatsApp não for executado.

## CRIT-MAPA-GEOCODIGO-REAL (P0)
- Perfil: SECRETARIA
- Rota: /reports/membership-map
- Esperado: Geocódigo do endereço, não o centro da região
- Obtido: há coordenada própria de endereço, distinta do centro da RA: Geocódigo real não executado. A API devolveu 0 pontos de RA e 0 pontos de endereço.
- Reteste: Só aprovar com um provedor de geocódigo e coordenada do endereço.

## CRIT-TRILHAS-SECRETARIA (P1)
- Perfil: SECRETARIA
- Rota: /discipleship/tracks
- Esperado: Secretaria opera Conexões e Trilhas
- Obtido: a secretaria consulta as trilhas: HTTP 403 Papel insuficiente | a secretaria busca pessoas da trilha: HTTP 403 Papel insuficiente
- Reteste: Se continuar 403, a experiência pedida para a secretaria não está neste SHA.

## O que não está aprovado
- Aceite publicado: não.
- Geocódigo real, WhatsApp executado, planilha original e sessão publicada não foram aprovados.
- MFA e SSO não foram desligados.
