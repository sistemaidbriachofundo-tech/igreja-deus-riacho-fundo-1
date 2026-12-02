# Defeitos para o integrador

SHA avaliado: `671c1c9ca1342191e4e4e86c1f2285198625c6aa`. Ambiente: API e Postgres locais descartáveis, MFA ligado. O preview não foi usado como aceite.

Nenhuma falha funcional permanece nesta rodada. O único FAIL da auditoria no `de6280f`, `TELA-EVENTOS-INSCRICAO`, passou no reteste: sem slug e com slug inválido a página mostra Voltar à agenda, sem formulário; a consulta lenta oferece nova tentativa; o slug válido confirma a inscrição gratuita, mostra o QR e a releitura fica `CONFIRMED` sem intenção de pagamento.

Quatro outros casos falharam na primeira passagem e passaram no reteste imediato, com o mesmo checkout e o mesmo Postgres local: login e ativação de acesso sob carga do Next, a escala do membro quando a vaga designada ainda estava em rascunho, e a substituição do Louvor quando o primeiro candidato já ocupava o dia. Não há defeito de produto restante nesses casos.

## O que não está aprovado

- Aceite publicado: não. Esta rodada é local, com Postgres descartável e contas @example.test.
- MFA e SSO não foram desligados. Nenhum banco de HML ou produção foi usado.
- PNG, HTTP 200 e o preview da Vercel não entram como aprovação.
- A API QA publicada permanece no `de6280f`. O DEV com SSO continua sem sessão autorizada.
- O build local de `/404` e o preview `dpl_Fg3KnDXc6MSyo3F2hjh2qUPa3sw4` estão na seção externa, fora dos 135 casos.
