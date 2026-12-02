# Defeitos para o integrador

SHA avaliado: `7af5200a2020770dcaf3a526cd589b2aaa87c554`. Ambiente: API e Postgres locais descartáveis, MFA ligado. O preview não foi usado como aceite.

Nenhuma falha funcional nesta rodada. Os casos BLOCKED continuam sem aceite.

## O que não está aprovado
- As quatro falhas de fonte do SHA provisório (pendências sem ministério, atalhos de Louvor e Atmosfera, conta sem papel e rotas /agenda/ e /quem-somos/) não se repetem em 7af5200a.
- A geração de Louvor por função em janeiro/2027 não está neste SHA. Os oito casos LOUVOR-JAN2027 ficam bloqueados até o commit de6280f01953501bbd595862d92ef710beaa403c.
- Os casos TELA continuam bloqueados: a abertura da tela não exercita cada botão, filtro e formulário.
- O preview da Vercel e o HTTP 200 não entram como aprovação. A API QA publicada segue no SHA anterior.
- MFA e SSO não foram desligados. Nenhum banco de HML ou produção foi usado.
