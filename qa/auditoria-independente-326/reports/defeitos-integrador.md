# Defeitos para o integrador

SHA avaliado: `756412ecfe84c73240b730972a3e96946c61560f`. Ambiente: API e Postgres locais descartáveis, MFA ligado. O preview não foi usado como aceite. As saídas brutas estão em `reports/saidas-backend/`.

## CRIT-NIVER-LISTA (P1)
- Perfil: SECRETARIA
- Rota: /app/secretaria/aniversariantes/
- Esperado: Aniversariantes da fixture, filtro e contato
- Obtido: a agenda abre com filtro e a fixture identificada: ID Riacho 1
Igreja de Deus

GOVERNANÇA MINISTERIAL

Início
Secretaria
Pessoas
Mapa da Membresia
Admissões
Aniversariantes
Carteirinhas
Conexão e Trilhas
Ministérios
Gestão de eventos
GESTÃO E CONTEÚDO
Mídia e conteúdo
Aniversariantes
Administração · Riacho Fundo I
Buscar no painel
3
Minha conta
Secr
- Reteste: Repetir o filtro da fixture.

## RETESTE-P0-ATMOSFERA (P0)
- Perfil: LIDER_ATMOSFERA
- Rota: /app/ministerios/?ministry=atmosfera&aba=escalas
- Esperado: Módulo repetido no mesmo culto permanece visível e nada é apagado
- Obtido: a tela avisa que o histórico não foi apagado: ID Riacho 1
Igreja de Deus

GOVERNANÇA MINISTERIAL

Início
Ministérios
Todos os ministérios
Atmosfera (voluntariado)
Escalas
Ministérios
Administração · Riacho Fundo I
Buscar no painel
2
Minha conta
Liderança de ministér
- Reteste: Repetir dois registros do mesmo módulo e reler a lista.

## RETESTE-P0-MAPA (P0)
- Perfil: SECRETARIA
- Rota: /app/secretaria/pessoas/mapa/
- Esperado: Sete regiões pelo texto do endereço, sem geocódigo real e sem casa
- Obtido: a tela mostra zero geocódigos reais: ID Riacho 1
Igreja de Deus

GOVERNANÇA MINISTERIAL

Início
Secretaria
Pessoas
Mapa da Membresia
Admissões
Aniversariantes
Carteirinhas
Conexão e Trilhas
Ministérios
Gestão de eventos
GESTÃO E CONTEÚDO
Mídia e conteúdo
Mapa da Membresia
Admi
- Reteste: Repetir a massa sintética regional e reler o mapa sem provedor externo.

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

## RF1-ATMOSFERA (P0)
- Perfil: LIDER_ATMOSFERA
- Rota: /app/ministerios/?ministry=atmosfera&aba=escalas
- Esperado: Calendário do culto e dois registros do mesmo horário preservados
- Obtido: a tela diz que o histórico repetido não foi apagado: ID Riacho 1 Igreja de Deus GOVERNANÇA MINISTERIAL Início Ministérios Todos os ministérios Atmosfera (voluntariado) Escalas Ministérios Administração · Riacho Fundo I Buscar no painel 2 Minha conta Lid
- Reteste: Repetir dezembro/2026 com as duas Ofertas ou os dois registros do mesmo módulo.

## RF1-MAPA (P0)
- Perfil: SECRETARIA
- Rota: /app/secretaria/pessoas/mapa/
- Esperado: Mapa ao lado das contagens da API, sem casa e sem geocódigo real
- Obtido: a API devolve regiões e a tela repete esses nomes: HTTP 200; regiões Riacho Fundo I, Núcleo Bandeirante, Guará, Samambaia, Recanto das Emas, Águas Claras, Riacho Fundo II | o painel de regiões continua em 390: atlas 2
- Reteste: Repetir o mapa com a massa regional sintética.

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
- Obtido: o líder gera o mês sem uma etapa do ministro: HTTP 409
- Reteste: Repetir a geração de janeiro/2027 no mesmo SHA com a massa sintética.

## LOUVOR-JAN2027-EXPORT (P0)
- Perfil: LIDER_LOUVOR
- Rota: /app/servir/louvor/
- Esperado: A escala do mês sai em PDF e em planilha
- Obtido: o PDF da escala começa com o cabeçalho de PDF e tem conteúdo: HTTP 0 bytes 0
- Reteste: Repetir a geração de janeiro/2027 no mesmo SHA com a massa sintética.

## O que não está aprovado
- Aceite publicado: não. Esta rodada é local, com Postgres descartável e contas @example.test.
- MFA e SSO não foram desligados. Nenhum banco de HML ou produção foi usado.
- PNG, HTTP 200 e o preview da Vercel não entram como aprovação.
- A API QA publicada e o DEV com SSO continuam sem sessão autorizada.
