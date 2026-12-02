# Defeitos para o integrador

SHA avaliado: `de6280f01953501bbd595862d92ef710beaa403c`. Ambiente: API e Postgres locais descartáveis, MFA ligado. O preview não foi usado como aceite.

## TELA-EVENTOS-INSCRICAO (P2)

- Perfil: PORTAL
- Rota: `/eventos/inscricao/`
- Esperado: o formulário de inscrição aparece e pode ser usado
- Obtido: a página mostra o título "Inscrição em evento" e permanece em "Carregando evento", sem formulário, em 1440 e em 390. A rota não recebe um evento na URL.
- Reteste: abrir a inscrição a partir de um evento publicado da agenda e repetir o formulário.

## O que não está aprovado

- Aceite publicado: não. Esta rodada é local, com Postgres descartável e contas `@example.test`.
- MFA e SSO não foram desligados. Nenhum banco de HML ou produção foi usado.
- PNG, HTTP 200 e o preview da Vercel não entram como aprovação.
- A API QA publicada e o DEV com SSO continuam sem sessão autorizada.
- Os oito casos de Louvor em janeiro/2027 passaram na API, no banco e na tela desta máquina. Isso não é aceite do ambiente publicado.
