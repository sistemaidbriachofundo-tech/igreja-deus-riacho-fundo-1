# Canal oficial — aplicativo e Web Push

Decisão de 03/12: o canal oficial é o aviso dentro do aplicativo e a notificação no dispositivo. WhatsApp não entra. Esta entrega fica na branch de DEV, sem HML, produção, `main`, alias ou banco compartilhado.

## O que passou a valer

- A mesa de aniversariantes registra o aviso no aplicativo. Não há sandbox, rótulo de WhatsApp nem dependência de telefone.
- Pastor, secretaria e líder recebem o cuidado do dia, sem o nome na notificação do aparelho. Quem faz aniversário não entra como assunto do próprio cuidado.
- O integrante com acesso recebe a mensagem de aniversário no aplicativo. Menor segue para a conta do responsável, quando ela existe.
- Escala, lembrete e confirmação continuam na agenda já existente e passam a usar o mesmo texto genérico na tela bloqueada.
- A confirmação da inscrição em evento ganha aviso no aplicativo. O e-mail do QR e o e-mail de ativação de acesso permanecem.
- O histórico, a contagem de não lidas e o link de abertura ficam no sino. A leitura continua idempotente.
- O mesmo aviso não é gravado duas vezes. Se o provedor falha, a tentativa seguinte reenvia. Se o dispositivo responde 404 ou 410, a inscrição é removida.
- Sem chave VAPID, ou sem aparelho ativado, o aviso fica só no aplicativo. Nada é enviado para fora.

## Prova local

- `apps/api/src/notifications/official-notice.spec.ts` cobre idempotência, ausência de rede sem chave, texto da tela bloqueada, revogação 410 e reentrega.
- `apps/api/src/piloto/birthday-notices.service.spec.ts` cobre papéis, congregação e a recusa de WhatsApp.
- O service worker mostra `lockTitle` e `lockBody`. O corpo com nome não vai para a notificação do sistema.

## Bloqueio consciente

Prova em aparelho real: bloqueada. Não há dispositivo de teste autorizado nesta sessão, e não foi pedida chave nem contratado serviço. O envio para `web-push` só ocorre com `ROSTER_PUSH_ENABLED` e as três variáveis `ROSTER_VAPID_*` já previstas no código de escalas. Nenhum endpoint real foi contactado.

## Fora desta frente

- O pedido interno de consentimento do telefone dos Grupos de Amizade continua na issue 366. Esta frente não publica telefone de grupo.
- Atalhos manuais que apenas abrem um aplicativo no celular da equipe não são o canal oficial e não foram transformados em envio automático.
