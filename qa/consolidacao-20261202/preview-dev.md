# Preview DEV e smoke autenticado, sem desligar a proteção

Este roteiro não é aceite. Não desliga SSO nem MFA, não usa bypass, não grava massa e não aponta para HML ou produção.

## O que cada endereço faz

- Web publicado: continua atrás da proteção da Vercel. Quem já pertence ao time entra pelo SSO no próprio navegador. Este ambiente não tem token de bypass e não deve receber um.
- API QA isolada: `https://id-riacho1-api-qa.vercel.app`. O smoke abaixo só lê saúde e rotas anônimas.
- Fixture local: o stub em `apps/web/scripts/synthetic-auth-stub.mjs` não lê `.env`, não abre banco e só aceita e-mail `@example.test`.

`apps/web/next.config.ts` só injeta a API QA nas branches `feat/rf1-revisao-18-11` e `chatgpt/rf1-pacote-front-dev-20261120`. A branch `dev/fechamento-20261202` não está nessa lista. Um preview dela só fala com a API QA se o projeto Vercel já definir `NEXT_PUBLIC_API_URL` para preview. Não apontar essa variável para a API de HML ou de produção.

## 1. Smoke da API QA, sem sessão

Na raiz do repositório:

```bash
node qa/security-f11/src/qa-api-smoke.mjs
```

O script recusa cabeçalho de bypass. Sem `--login-check`, nenhuma senha sai da máquina. Resultado esperado: `/ready` e `/health` em 200, `/auth/me` e `/audit-logs` e `/credentials/me` em 401. HTTP 200 aqui é alcance da API, não jornada autenticada.

## 2. Smoke autenticado só na fixture local

A senha fica na variável `STUB_PASSWORD` do operador, com 16 caracteres ou mais. Não usar senha pública, não colar a senha no chat e não gravar a variável no repositório.

```bash
export STUB_PASSWORD="$(openssl rand -base64 24)"
npm run stub:auth -w @idbrf/web
```

Em outro terminal, na raiz:

```bash
NEXT_PUBLIC_API_URL=http://127.0.0.1:4010 \
NEXT_PUBLIC_HML_ENABLED=true \
NEXT_PUBLIC_BASE_PATH= \
npm run dev -w @idbrf/web -- --port 3000
```

Abrir `http://127.0.0.1:3000/login/`. Os e-mails fictícios já estão no stub: `admin.sintetico@example.test`, `pastor.sintetico@example.test`, `secretaria.sintetica@example.test`, `tesouraria.sintetica@example.test`, `lider.sintetico@example.test`, `membro.sintetico@example.test`, `convidado.sintetico@example.test`, `editor.sintetico@example.test`. A senha é o valor de `STUB_PASSWORD` desta sessão.

O que esse smoke cobre: login, `/auth/me` e as rotas que o stub responde (lista vazia de pessoas, escala futura do membro, ministério sintético de Louvor para o admin). O que ele não cobre: MFA, banco, OFX, pagamento, push, e-mail e o web publicado.

## 3. Preview publicado, com a proteção ligada

1. Publicar a branch `dev/fechamento-20261202` no projeto de preview já existente, sem alterar HML ou produção.
2. Manter Deployment Protection e MFA.
3. Uma pessoa do time abre a URL, conclui o SSO da Vercel e, no admin, o MFA já cadastrado.
4. Conferir no navegador, com conta sintética já existente no QA, apenas leitura: home do perfil, uma rota de secretaria, uma de tesouraria e uma de escala. Não criar pessoa, não importar OFX e não disparar aviso.
5. Se o SSO responder 302 para `vercel.com/sso-api`, o caso continua BLOCKED. Não contornar.

Contas sintéticas já provisionadas no QA não têm senha neste repositório. Quem for usar uma delas precisa da senha no cofre autorizado do time, fora do git e fora do chat.
