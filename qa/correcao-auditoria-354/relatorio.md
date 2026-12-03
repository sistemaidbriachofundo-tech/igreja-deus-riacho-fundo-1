# Correção dos quatro FAIL da auditoria #354

Base: `dev/fechamento-20261202` em `f90b69aeae8fba233a820a67331ffa359ff314f4`.
SHA desta correção: `1833e39af586dcaa36a9df3e641d9af0f5cdb2bc`.
SHA auditado: `299c1a58d62144fd111ec99b2c54c0f39e4eec7d`.
Ambiente: testes locais e Postgres 16 descartável (`qa354`), apagado ao final. Nenhum WhatsApp, e-mail, push, pagamento ou geocódigo externo saiu da máquina. `main`, HML, produção e alias não foram alterados.
Aceite: não declarado. A sessão do DEV publicado continua bloqueada.

## Casos

| ID | Esperado | Resultado local | Evidência |
| --- | --- | --- | --- |
| CRIT-TRILHAS-SECRETARIA | Secretaria da própria congregação consulta trilhas e busca pessoas. Outra congregação, membro, tesouraria, convidado, editor e liderança de outro ministério continuam sem acesso. O cadastro de grupos não foi aberto para a secretaria. | PASS | `connection-access.spec.ts`, `persona-route-denial.spec.ts`, `verificar-postgres.ts`. Capturas `screenshots/trilha-secretaria-1440.png` e `trilha-secretaria-390.png` |
| CRIT-NIVER-AVISO | O aviso interno não vai para o pastor que é o aniversariante. Secretaria e outro pastor continuam recebendo. | PASS | `birthday-notices.service.spec.ts`. No Postgres descartável ficaram 2 avisos, sem o pastor aniversariante, e a segunda execução criou 0. |
| CRIT-NIVER-WHATSAPP | Fluxo com confirmação do destinatário e adaptador sandbox/noop, sem disparo real. | PASS do fluxo local. O julgamento da #354 que exige pedido a `wa.me` ou WhatsApp Cloud permanece bloqueado de propósito. | `POST /reports/birthday-whatsapp` e releitura do recibo. Capturas `screenshots/aniversario-sandbox-1440.png` e `aniversario-sandbox-390.png` |
| CRIT-MAPA-GEOCODIGO-REAL | Geocódigo efetivo de endereço sintético, com cobertura, erro e privacidade. | PASS do adaptador local. Provedor externo bloqueado: não há endpoint nem segredo autorizado, e endereço real não sai do processo. | `address-geocoder.test.ts`, `membership-map-access.spec.ts`. Capturas `screenshots/mapa-geocodigo-1440.png` e `mapa-geocodigo-390.png` |

## CRIT-TRILHAS-SECRETARIA

`SECRETARIA` entrou na lista explícita de Conexões e Trilhas, no guard e em `canManageConnection`, só com grant da própria congregação e sem ministério. Membro, tesouraria, convidado, edição, publicação, liderança de outro ministério e secretaria de outra igreja continuam negados. `GET /small-groups` e a edição de grupos permanecem com pastor, administração e liderança.

No Postgres descartável, a secretaria listou a trilha e encontrou "Ana Exemplo". Membro, tesouraria e a outra congregação foram recusados.

## CRIT-NIVER-AVISO

Quem faz aniversário no dia sai da lista de destinatários, inclusive quando também é pastor. Secretaria e pastor que não fazem aniversário nesse dia continuam no aviso. A segunda execução não duplica o registro.

## CRIT-NIVER-WHATSAPP

O padrão é `WHATSAPP_ADAPTER=sandbox`. `noop` confirma o destinatário e não entrega. Os dois gravam auditoria local com `externalDelivery: false` e não montam `wa.me`, API do WhatsApp nem Graph. O nome precisa ser confirmado. Menor, contato bloqueado, telefone ausente, membro e outra congregação são recusados. A fixture `qa_birthday_` não usa telefone real.

Bloqueio: o caso da #354 marca o fluxo como executado somente se o navegador pedir `wa.me`, `api.whatsapp`, `web.whatsapp` ou `graph.facebook`, e ao mesmo tempo exige que nenhum pedido externo exista. As duas condições não podem passar juntas. A alternativa é o sandbox local. Nenhum provedor foi contratado e nenhum segredo foi buscado.

## CRIT-MAPA-GEOCODIGO-REAL

`GEOCODER_ADAPTER=local-synthetic` é o padrão. Ele só calcula coordenada de endereço sintético já associado a uma região administrativa, deslocada do centro oficial. Endereço sintético sem região fica sem ponto. Endereço real não é enviado e não vira coordenada de casa. `noop` não inventa ponto. O valor `external` também fica no adaptador local.

A resposta segue com o agregado por região. O bloco `geocoding` traz contagem, erro e os pontos sintéticos, sem o texto do endereço. Membro e outra congregação continuam em 403.

Bloqueio: não há provedor externo autorizado neste ambiente. Nominatim, Google e qualquer outro serviço não foram chamados. A alternativa comprovada é o adaptador local. O caso da #354 olha só `regions[]` e pede, ao mesmo tempo, um ponto de endereço e zero pontos de endereço. Por isso o centro da região administrativa não foi trocado por coordenada de casa.

No Postgres descartável, um endereço `Rua Sintética …, Riacho Fundo I` recebeu ponto próprio, dois sintéticos sem região ficaram sem ponto, um endereço real permaneceu só no cadastro e o JSON do mapa não trouxe o texto da rua.

## Verificação

- Shared, incluindo o geocódigo: 129 testes, 0 falhas.
- API dos casos alterados: conexão, avisos, mapa e guard de persona.
- Web: navegação, mesa de conexão e aniversariantes. Typecheck de API e web.
- Postgres 16 descartável: `qa/correcao-auditoria-354/verificar-postgres.ts`, com as 57 migrações já existentes. Banco apagado depois da leitura.
- Telas 1440 e 390 com sessão sintética local. Nenhum pedido a WhatsApp ou geocódigo externo durante as capturas.

## O que continua aberto

- Aceite publicado: não.
- Sessão do DEV com SSO e MFA: bloqueada. As capturas são do servidor local.
- Safari físico: não exercitado.
- Planilha original da liturgia: fora desta correção.
