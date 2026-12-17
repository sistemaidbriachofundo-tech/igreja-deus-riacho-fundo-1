# Refresh do HML a partir de um backup de produção

O agente não executa este procedimento e não recebe credencial. Quem opera confirma o acesso somente leitura e o banco de destino.

## Antes de conectar

1. Confirme que a URL de produção é somente leitura e que o destino é um Postgres local, sem endpoint público e sem o aplicativo apontando para ele.
2. Faça um backup do HML atual antes de trocar a conexão.
3. Pare cron, webhooks, PIX, Mercado Pago e qualquer worker de envio do destino.
4. Credenciais ficam em arquivo de ambiente restrito ao usuário. Não as coloque em argumento, log, CI, artefato ou repositório.

## Dump e restore

```bash
umask 077
pg_dump --host "$PROD_HOST" --port "$PROD_PORT" --username "$PROD_READONLY_USER" \
  --dbname "$PROD_DB" --format=custom --no-comments --file "$DUMP"
createdb idbrf_hml_refresh
pg_restore --host 127.0.0.1 --username "$LOCAL_USER" --dbname idbrf_hml_refresh \
  --no-owner --no-privileges "$DUMP"
```

`$DUMP` fica fora do repositório. Apague-o depois da exportação sanitizada.

## Anonimização

```bash
APPLY=1 \
SANITIZED_DUMP_PATH="$HOME/idbrf-hml-sanitizado.sql" \
DATABASE_URL="postgresql://$LOCAL_USER@127.0.0.1/idbrf_hml_refresh" \
  node scripts/hml/anonymize-refresh.mjs
```

O script recusa host que não seja local e nome de banco sem `hml`, `isolated`, `refresh` ou `anon`. Roda numa transação. Coluna sem política, FK órfã ou mudança de contagem desfaz tudo. `ANONYMIZE_READY` não faz o processo terminar com sucesso.

A exportação em `SANITIZED_DUMP_PATH` é o arquivo que pode ir para o HML. Ela não carrega o WAL nem o dump cru.

## Conferir antes de apontar o HML

- Schema e migrações iguais aos do build aprovado.
- FKs válidas e contagens das tabelas preservadas, exceto sessões, MFA, tokens, push, convites, filas e webhooks, que ficam vazias.
- Busca sem e-mail, telefone, CPF, nome real, segredo, PIX ou hash antigo.
- `users.mfa_required` permanece como estava. A política de MFA não é desligada.
- Nenhum worker de envio, cron, PIX ou Mercado Pago habilitado.
- Contas de teste novas, com senha definida pelo operador e MFA ainda exigido. Não reutilize senha de produção.

## Rollback

Se a validação falhar, não troque a `DATABASE_URL` do HML. Restaure o backup do HML tomado no passo inicial e mantenha o aplicativo na base anterior. O dump cru de produção continua só na máquina do operador e deve ser apagado.
