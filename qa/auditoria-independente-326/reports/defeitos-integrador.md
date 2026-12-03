# Defeitos para o integrador

SHA avaliado: `a13fc83c247af9ceee1e2e70beeb36b1fd9fc9fc`. Ambiente: API e Postgres locais descartáveis, MFA ligado. O preview não foi usado como aceite.

Nenhuma falha funcional nesta rodada. Os casos BLOCKED continuam sem aceite.
## O que não está aprovado
- Aceite publicado: não. Esta rodada é local, com Postgres descartável e contas @example.test.
- MFA e SSO não foram desligados. Nenhum banco de HML ou produção foi usado.
- PNG, HTTP 200 e o preview da Vercel não entram como aprovação.
- A API QA publicada e o DEV com SSO continuam sem sessão autorizada.
