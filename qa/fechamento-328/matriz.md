# Frente 328 — ministérios e escalas

Base `fix/dev-sonar-20261130` em `4fac7266a1d987a7d812050dc52b5898b56726cb`. Sessão https://cursor.com/agents/bc-a881bd0d-8494-4836-8828-2bac8eaa3bc3. Nada foi promovido para HML ou produção. O shell compartilhado, que está com a integração da #326, não foi alterado.

A regra de indicador por grant da #327 não estava nesse SHA. Ela entrou só no agregado de escalas: o líder conta o próprio ministério; secretaria, pastor e administração continuam na congregação.

| Resultado | Casos |
| --- | ---: |
| PASS | 8 |
| FAIL | 0 |
| BLOCKED | 4 |
| NOT_RUN | 2 |
| Total | 14 |

Os 8 PASS são asserções de consulta, data, nome ou permissão. Não são prontidão do produto. A jornada autenticada no DEV, o MFA do admin, o iPhone e a gravação no Neon QA continuam bloqueados. Confirmação com massa nova e aviso de 24h não rodaram.
