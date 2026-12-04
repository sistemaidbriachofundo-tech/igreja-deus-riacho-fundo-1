Consolidação DEV 02/12/2026
Base: fix/dev-sonar-20261130 4fac7266a1d987a7d812050dc52b5898b56726cb
Branch: dev/fechamento-20261202
Fontes: #332 ee3634ddefd26d70303fc159d417ee6683dccc23, #333 5b363bec3da05836b7bbeb3bc311c3b6ad0792f7, #334 786760e8eee7ef2db92a47824c37cce1c827e5b6, #335 44fcb51287a868e981892c67f013be66f48ea785, #336 5ba599f8c732c68f93380f1e3f35e3459d46fa32, #337 c4a23e97b4c889832ac919ee05ba7c012171ba4f

Falha de escala da #334
ministry-home.test.tsx esperava esc-homens-01 com serviceAt 2026-11-14.
Em 02/12/2026 esse culto está fora do mês corrente.
A #335 passou a usar o mês corrente em America/Sao_Paulo.
Reteste na árvore integrada: o arquivo passou dentro da suíte web, 0 falhas.

Suítes
web vitest: Test Files 96 passed (96); Tests 642 passed (642); depois 4 testes node, 0 falhas. WEB_EXIT 0
api jest: Test Suites 1 skipped, 150 passed, 150 of 151; Tests 3 skipped, 1048 passed, 1051 total. API_EXIT 0
shared: exit 0, 1 caso pulado, 0 falhas
db: 1 teste passou; postgres integration F2 SKIP sem RUN_PG_INTEGRATION. DB_EXIT 0
scripts de guarda: 23 testes, 22 passaram, 1 pulado, 0 falhas. ROOT_SCRIPTS 0
typecheck api/web/db/shared: TYPECHECK_EXIT 0
lint api/web/db/shared: LINT_EXIT 0
  avisos: LoginScreen, PersonPortrait e CredentialCard no-img-element; PublicLiveSections e TreasuryPanel exhaustive-deps
api build nest: API_BUILD 0
web build next + verify-export: 50 HTML pages, 20 required routes, 1516 local references. WEB_BUILD 0

SHA-256 dos logs locais completos
168642a532d61d34dfe3e325663f83065b2a85f29679f969c9dd22ff16e88769  web-test.log
38b9ed18acaf5c0c03af6c00623116e26cdf161ee9bda14627905a3f62b9fdfc  api-test.log
2920c6908f2a71ffacd3068d7c206ebd0eec8ac0bd21c43a0a7bc3e8be7c2a3f  shared-test.log
5f90585e7e7e38dc0a40423fd93566e3259f667dda2c281c074b74804e3fbe86  db-test.log
61f5c5920ee012d3bcecbd085dd8efa2683f9c68c5a64ddda4032ab008125272  typecheck.log
fccfa848a4784b013042ef3ae16c9383f4ba05aa4a07d718f18e3bb4672fcb24  lint.log
2a9629c6f64bff462314266553f7f0f618fa4d21a03423d45a0cd0ae6127bf7c  api-build.log
ae111dbf0822eda4ec2c52b93e021c2160b6c2a03c39ce140a00aca4672bbb13  web-build.log
822427d7d0440f62ee25bf8ce6ede4b89bdf97d6c142dab6336405fa312a4676  root-scripts.log

Lacunas que continuam
DEV publicado, MFA do admin e Safari/iPhone: BLOCKED
Checkout sandbox real, push e e-mail real: NOT_RUN
HML e produção: NOT_RUN
Nenhuma massa foi gravada e nenhum banco real foi alterado.

Delta OFX da #336
Origem d74e096bc46ca63835e2901e6724b63ebe0fc50c, pai 5ba599f8c732c68f93380f1e3f35e3459d46fa32.
Cherry-pick e8fccdae960c4a5a0a4c8ae63ef5fbfed09c26c6 em finance.service.ts e treasury-close.spec.ts.
O recheck dentro da transação devolve o lote existente com alreadyImported verdadeiro. Arquivo de outra organização ou igreja não é reutilizado.
A PR #336 inteira não foi reaplicada.

Regressão depois do cherry-pick
finance jest: 4 suítes, 41 testes, 0 falhas. OFX_JEST 0
api tsc: API_TSC 0
api jest completa: 150 suítes passaram, 1 pulada; 1050 testes passaram, 3 pulados, 1053 no total. API_REG 0
eslint dos dois arquivos: OFX_LINT 0
vitest tesouraria: 2 arquivos, 4 testes. VITEST 0

SHA-256
72949b5df44603dafcfef1da7e3d9de6f1bf3609bb1bc4045c1e7b20703a8b72  ofx-jest.log
41d0013bcb5ac668429ac355babe3ddd96a018b0bc8a9ed5c502091332b9c338  api-tsc.log
21da5ead6bbcf740b3a9cacd78e3ff099f745cdb59a3f40241c5621423d05413  api-regression.log
cfc8f03c6fe35834ff20a019e951deac5fb6ddc0f768f00cb97a1304f107df7e  ofx-lint.log
1a4bffe8dcf3b7c9e28931594030434de072e05fd75ebc91ae40a356d89509d6  treasury-vitest.log
d894544e94beea28715b448bf03c887320c741f680dd9ba6eccd421fb13f682e  api-qa-smoke.json

API QA publicada, sem login
origin https://id-riacho1-api-qa.vercel.app
commit observado 5f32bb3fd400
mfaBlocking true
/ready e /health 200; /auth/me, /audit-logs e /credentials/me 401; métricas internas 404
Esse alcance não publica o delta OFX e não autentica ninguém.

Louvor P0 da #340
Delta exclusivo 523a999c1939ce18e39e98154c2acef0c09cff28, pai 44fcb51287a868e981892c67f013be66f48ea785.
Cherry-pick bc41d081 sobre 7af5200a. A #335 e a #336 não foram reaplicadas.
Nenhum arquivo alterado depois da #335 coincidiu com os arquivos desse delta.

Suítes depois do Louvor
web vitest: 97 arquivos, 644 testes, 0 falhas; mais 4 testes node, 0 falhas
api jest: 151 suítes passaram, 1 pulada; 1059 testes passaram, 3 pulados, 1062 no total
shared: 0 falhas, inclui louvor-functions.test.ts
db: 1 teste passou; postgres integration F2 SKIP
typecheck api, web, db e shared: passou
roster-louvor-kairos.spec.ts e roster-month-louvor.spec.ts: 15 testes, 0 falhas
Negativos nessa execução: ministro sem cargo não gera; líder de grant que não é a liderança geral não gera; preparar o mês não grava habilitação; designação e substituição sem a função são recusadas; vaga sem função é recusada; vaga genérica fica aberta; bateria sem habilitado não recebe o guitarrista; impedido não entra em outra função.
