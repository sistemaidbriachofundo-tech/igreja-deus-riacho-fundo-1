# Deploy do SHA `a13fc83c` — ainda não é aceite

A branch `dev/fechamento-20261202` está em `a13fc83c247af9ceee1e2e70beeb36b1fd9fc9fc`.
A árvore git desse commit é `f8593465deeb7b8be9ca5002b681b3f62d9c68de`, igual à da #355.
O endereço oficial que o responsável viu continua no SHA `4fac7266`. O preview `dpl_H5C6fPAGSVbBkdLMh85yhhQpEuAU` é publicação intermediária. Não conta como aceite.

`main`, HML, produção e alias não foram alterados. As duas migrações abaixo não foram executadas no Neon QA.

## Web

Publicar somente o projeto de preview já existente, na branch `dev/fechamento-20261202`, no commit `a13fc83c`.

- Não apontar o alias de produção nem o de HML para esse deployment.
- Manter a Deployment Protection. Sem cookie, a resposta esperada continua 302 para o SSO da Vercel.
- `apps/web/next.config.ts` só injeta `https://id-riacho1-api-qa.vercel.app` nas branches `feat/rf1-revisao-18-11` e `chatgpt/rf1-pacote-front-dev-20261120`. Nesta branch, o ambiente Preview do projeto de DEV precisa ter `NEXT_PUBLIC_API_URL` com exatamente esse endereço de QA. Não usar a API de HML nem a de produção.
- Depois do deploy, conferir o SHA no painel da Vercel. Ele precisa ser `a13fc83c247af9ceee1e2e70beeb36b1fd9fc9fc` ou um commit posterior que não mude `apps/` nem `packages/`.

Build local deste SHA: `npm run build -w @idbrf/web` saiu 0. O export estático passou com 50 páginas HTML, 20 rotas exigidas e 1546 referências locais.

## API

O processo publicado da API QA não acompanha este SHA até um deploy explícito desse serviço. O código novo lê `birthdayNoticeSubject`. Sem a segunda migração, essa leitura quebra. A ordem, quando houver autorização específica para o banco de QA, é:

1. Conferir `_prisma_migrations` no banco de QA e parar se alguma das duas já estiver aplicada.
2. Aplicar `packages/db/prisma/migrations/20261202235900_ministry_event_rosters/migration.sql`.
3. Aplicar `packages/db/prisma/migrations/20261203120000_birthday_notice_subjects/migration.sql`.
4. Só então publicar a API a partir deste SHA.

Não rodar `migrate deploy` com a URL do Neon a partir desta sessão. Não reutilizar segredo de HML. Não apontar o comando para produção.

### `20261202235900_ministry_event_rosters`

Remove o índice único `rosters_portal_event_id_key`. Cria `rosters_portal_event_id_ministry_id_key` em `(portal_event_id, ministry_id)` e `rosters_portal_event_without_ministry_key` em `portal_event_id` apenas quando `ministry_id` é nulo. O índice antigo impede duas escalas no mesmo evento, então a troca cabe numa transação. Se já existir par repetido de evento e ministério, o índice novo falha e a migração deve ser interrompida.

### `20261203120000_birthday_notice_subjects`

Cria a tabela `birthday_notice_subjects` com chave `(notice_id, subject_person_id)`, índice em `subject_person_id` e chave estrangeira para `birthday_notices(id)` com exclusão em cascata. Não apaga aviso já gravado. Falha se a tabela já existir ou se `birthday_notices` não existir. Não há chave estrangeira para pessoa.

## Prova local, já apagada

PostgreSQL 16 em `127.0.0.1`, banco vazio `idbrf_fechamento_descartavel`. `prisma migrate deploy` aplicou 58 migrações, inclusive as duas pendentes. Os dois índices de escala e a tabela `birthday_notice_subjects` existiam. O banco foi apagado. O Neon QA não foi contactado.

## Regressão neste SHA

| Verificação | Resultado |
| --- | --- |
| shared | 129 passaram, 0 falharam |
| API Jest | 154 suítes passaram, 1 pulada; 1077 testes passaram, 3 pulados |
| web Vitest | 105 arquivos, 665 testes |
| typecheck e build da API | passou |
| typecheck e build do web | passou |

A QA independente #357 (163 PASS, 0 FAIL, 4 BLOCKED) permanece a evidência daquela rodada. Esta regressão não a substitui e não declara aceite.

## Leitura de 03/12, depois do fast-forward

O fast-forward `f90b69ae..a13fc83c` entrou sem descarte de commit. O commit `95be28a8` só acrescenta este arquivo. A árvore de produto de `apps/` e `packages/` continua igual à de `a13fc83c247af9ceee1e2e70beeb36b1fd9fc9fc`: `git diff a13fc83c HEAD -- apps packages` fica vazio. O preview `dpl_H5C6fPAGSVbBkdLMh85yhhQpEuAU` continua publicação intermediária da #355, não aceite.

Nesta sessão, sem sessão autenticada:

- `GET https://id-riacho1-api-qa.vercel.app/meta` respondeu `stage=non-production`, `pilot=true`, `hmlPublicUrl` vazio e `sourceSha=de6280f01953501bbd595862d92ef710beaa403c`.
- `GET https://id-riacho1-api-qa.vercel.app/ready` respondeu `database=ok`, `authState=prisma`, `mfaBlocking=true` e `commit=de6280f01953`.
- O web oficial `https://id-riacho1-web-hml-git-0d6b26-gustavomarqueslopes-cmds-projects.vercel.app/` respondeu 302 para `vercel.com/sso-api`. O SHA da página não foi lido. A observação do responsável de que o endereço oficial ainda está em `4fac7266` permanece. Nenhum desses endereços publica `a13fc83c`.

A suíte isolada rodou de novo em PostgreSQL 16 local, banco vazio `idbrf_rf1_isolated`, depois apagado. `prisma migrate deploy` aplicou as 58 migrações, inclusive `20261202235900_ministry_event_rosters` e `20261203120000_birthday_notice_subjects`. Os índices `rosters_portal_event_id_ministry_id_key` e `rosters_portal_event_without_ministry_key` existiam, e a tabela `birthday_notice_subjects` também. Os 3 testes de `rf1-escalas-oc.isolated.spec.ts` passaram. O Neon QA não foi contactado.

Antes de qualquer aplicação autorizada no Neon QA, a pessoa autorizada confere que não há par repetido. Se a consulta devolver linha, a migração de escala para:

```sql
SELECT portal_event_id, ministry_id, count(*)
FROM rosters
WHERE portal_event_id IS NOT NULL
GROUP BY 1, 2
HAVING count(*) > 1;
```

Depois do deploy autorizado, e só então, a conferência fecha quando o SHA publicado for o da branch e o estágio continuar fora de produção. Trocar `SHA` pelo `git rev-parse` da branch no momento do deploy. Se esse SHA for posterior a `a13fc83c`, `git diff a13fc83c "$SHA" -- apps packages` precisa continuar vazio.

```bash
SHA="$(git rev-parse origin/dev/fechamento-20261202)"
curl -fsS https://id-riacho1-api-qa.vercel.app/meta -o /tmp/qa-meta.json
curl -fsS https://id-riacho1-api-qa.vercel.app/ready -o /tmp/qa-ready.json
python3 - "$SHA" <<'PY'
import json, sys
sha = sys.argv[1]
meta = json.load(open("/tmp/qa-meta.json"))
ready = json.load(open("/tmp/qa-ready.json"))
assert meta.get("stage") == "non-production", meta.get("stage")
assert meta.get("pilot") is True
assert meta.get("hmlPublicUrl") in (None, "")
assert meta.get("sourceSha") == sha, meta.get("sourceSha")
assert ready.get("database") == "ok"
assert ready.get("authState") == "prisma"
assert ready.get("mfaBlocking") is True
assert ready.get("commit") == sha[:12]
print("API QA confere", sha)
PY
curl -sI --max-time 20 https://id-riacho1-web-hml-git-0d6b26-gustavomarqueslopes-cmds-projects.vercel.app/ 
```

Hoje a asserção de `sourceSha` falha de propósito: o valor lido é `de6280f01953501bbd595862d92ef710beaa403c`, não o SHA desta branch. O web sem cookie precisa continuar em 302 para o SSO. Não usar a API de HML nem a de produção para fazer a asserção passar. Não alterar alias nem proteção.
