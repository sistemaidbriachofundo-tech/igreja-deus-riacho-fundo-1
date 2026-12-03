# Correção dos quatro FAIL da auditoria #354

Base: `dev/fechamento-20261202` em `f90b69aeae8fba233a820a67331ffa359ff314f4`.
SHA desta correção: `1833e39af586dcaa36a9df3e641d9af0f5cdb2bc`.
SHA auditado: `299c1a58d62144fd111ec99b2c54c0f39e4eec7d`.
Ambiente: testes locais e Postgres 16 descartável (`qa354`), apagado ao final. Nenhum WhatsApp, e-mail, push, pagamento ou geocódigo externo saiu da máquina. `main`, HML, produção e alias não foram alterados.
Aceite: não declarado. A sessão do DEV publicado continua bloqueada.

## Casos

| ID | Esperado | Resultado local | Evidência |
| --- | --- | --- | --- |
| CRIT-TRILHAS-SECRETARIA | Secretaria da própria congregação lê a trilha, busca pessoas e matricula. Não cria trilha, etapa, mentor nem progresso, e não administra grupos. Outros papéis e outra congregação continuam sem acesso. | PASS | Comentário de permissão em `discipleship.controller.ts`. Capturas `screenshots/trilha-secretaria-1440.png` e `trilha-secretaria-390.png` |
| CRIT-NIVER-AVISO | O pastor aniversariante não recebe aviso sobre si. Se outra pessoa faz aniversário no mesmo dia, ele recebe o aviso dela. Secretaria e outro pastor continuam recebendo. | PASS | Dois testes em `birthday-notices.service.spec.ts`. No Postgres, o aviso do pastor teve só a outra pessoa como assunto. |
| CRIT-NIVER-WHATSAPP | Fluxo com confirmação do destinatário e adaptador sandbox/noop, sem disparo real. | PASS do fluxo local. O julgamento da #354 que exige pedido a `wa.me` ou WhatsApp Cloud permanece bloqueado de propósito. | `POST /reports/birthday-whatsapp` e releitura do recibo. Capturas `screenshots/aniversario-sandbox-1440.png` e `aniversario-sandbox-390.png` |
| CRIT-MAPA-GEOCODIGO-REAL | Geocódigo efetivo de endereço sintético, com cobertura, erro e privacidade. | PASS do adaptador local. Provedor externo bloqueado: não há endpoint nem segredo autorizado, e endereço real não sai do processo. | `address-geocoder.test.ts`, `membership-map-access.spec.ts`. Capturas `screenshots/mapa-geocodigo-1440.png` e `mapa-geocodigo-390.png` |

## CRIT-TRILHAS-SECRETARIA

A secretaria lê trilhas, pessoas, etapas, mentores, matrículas e progresso. Também matricula e atualiza situação e mentor. Criar trilha, etapa ou mentor, registrar progresso e administrar grupos continuam com pastor, liderança e administração. A lista está no comentário de `discipleship.controller.ts`. Membro, tesouraria, convidado, edição, publicação, liderança de outro ministério e secretaria de outra igreja continuam negados.

No Postgres descartável, a secretaria listou a trilha e encontrou "Ana Exemplo". Membro, tesouraria e a outra congregação foram recusados.

## CRIT-NIVER-AVISO

O aviso diário continua um por destinatário. Cada aviso guarda os assuntos em `birthday_notice_subjects`. A pessoa não entra como assunto de si mesma. Se o pastor é o único aniversariante, ele não recebe o aviso e a secretaria recebe. Se Ana também faz aniversário nesse dia, o pastor recebe um aviso cujo único assunto é Ana. A segunda execução não duplica o aviso.

## CRIT-NIVER-WHATSAPP

O sandbox e o noop gravam auditoria local com `externalDelivery: false`. Não há pedido a `wa.me`, API do WhatsApp nem Graph. O sandbox não é entrega real. A fixture aceita só `qa_birthday_ana`, `qa_birthday_lucas` e `qa_birthday_rita`, com o nome do catálogo. `qa_birthday_rita` está bloqueada. Um id com o prefixo e fora do catálogo é recusado. Fora de DEV/QA, até a fixture do catálogo é recusada. Menor, contato bloqueado, telefone ausente, membro e outra congregação também são recusados.

Bloqueio: o caso da #354 marca o fluxo como executado somente se o navegador pedir um host de WhatsApp e, ao mesmo tempo, exige que nenhum pedido externo exista. As duas condições não passam juntas. A alternativa é o sandbox local. Nenhum provedor foi contratado e nenhum segredo foi buscado.

## CRIT-MAPA-GEOCODIGO-REAL

O relatório separa três indicadores: geocódigo real, fixture e região administrativa. O geocódigo real fica em zero porque o provedor está ausente. A fixture só é reconhecida com `provenance: "fixture"` e `GEOCODER_RUNTIME=dev` ou `qa`. O texto do endereço, inclusive a palavra "Exemplo", não classifica ninguém. Nenhuma coordenada é calculada: um deslocamento por hash não é geocódigo. O mapa da membresia segue marcando só o centro da região administrativa. Endereços do cadastro entram como `registry` e permanecem no servidor.

Bloqueio: não há provedor externo autorizado. Nominatim, Google e qualquer outro serviço não foram chamados. O caso da #354 olha só `regions[]` e pede, ao mesmo tempo, um ponto de endereço e zero pontos de endereço.

No Postgres descartável, o mapa devolveu `realGeocoded: 0` e `fixtureRecognized: 0` para o cadastro. Uma chamada direta com proveniência explícita reconheceu uma fixture e manteve "Rua do Exemplo Real" como cadastro.

## Verificação

- Shared, incluindo o geocódigo: 129 testes, 0 falhas.
- API dos casos alterados: conexão, avisos, mapa e guard de persona.
- Web: navegação, mesa de conexão e aniversariantes. Typecheck de API e web.
- Postgres 16 descartável: `qa/correcao-auditoria-354/verificar-postgres.ts`, com a migração aditiva `birthday_notice_subjects`. Banco apagado depois da leitura.
- Telas 1440 e 390 com sessão sintética local. Nenhum pedido a WhatsApp ou geocódigo externo durante as capturas.

## O que continua aberto

- Aceite publicado: não.
- Sessão do DEV com SSO e MFA: bloqueada. As capturas são do servidor local.
- Safari físico: não exercitado.
- Planilha original da liturgia: fora desta correção.
