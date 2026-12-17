# Fechamento 331 — matriz

Base: `fix/dev-sonar-20261130` @ `4fac7266a1d987a7d812050dc52b5898b56726cb`.
Ambiente local: Next em `127.0.0.1:3000` com o prefixo padrão de desenvolvimento. Sem sessão, sem massa na API QA e sem dispositivo iPhone.
O web DEV publicado respondeu 302 para o SSO da Vercel. A proteção ficou ligada. A API QA respondeu 200 em `/health`; isso não é aceite de jornada.

| ID | Frente | Resultado | O que foi afirmado |
| --- | --- | --- | --- |
| SEC-BUSCA | Secretaria | PASS | `directoryTextIncludes` acha "Lima" e "ana.lima@example.test" e recusa um nome ausente. |
| SEC-FILTROS | Secretaria | PASS | Filtros avançados ficam recolhidos no cadastro. A busca, a situação, a família e a função voltam na URL depois do reload. Teste de componente e leitura do endereço. A lista autenticada no DEV publicado não foi aberta. |
| SEC-CADASTRO | Secretaria | NOT_RUN | Cadastro e edição na API QA exigem sessão. SSO do DEV bloqueou. |
| SEC-ADMISSAO | Secretaria | NOT_RUN | Protocolo real não foi criado. |
| SEC-CARTEIRINHA | Secretaria | NOT_RUN | Emissão não foi exercida. |
| SEC-MAPA | Secretaria | NOT_RUN | Mapa com massa fictícia não foi aberto. |
| SEC-ANIVERSARIOS | Secretaria | NOT_RUN | Lista de aniversariantes autenticada não foi aberta. |
| PAST-INDICADORES | Pastoral | PASS | Sem sessão ou após 12s a mesa deixa de ficar em reticências e mostra "—", com aviso para entrar de novo ou atualizar. |
| PAST-APROVACAO | Pastoral | NOT_RUN | O botão de aprovar/recusar continua no protocolo pastoral. Nenhuma admissão fictícia foi decidida na API. |
| PAST-ORACAO | Pastoral | NOT_RUN | A fila deixa o carregamento infinito quando não há sessão. Nenhum pedido foi lido ou concluído. |
| MEM-ESCALA | Membro | PASS | Na mesa do membro, "Minha escala" vem antes da carteirinha, o painel leva `data-featured="minha-escala"` e o atalho da trilha saiu das ações rápidas. A trilha fica recolhida abaixo. |
| MEM-MOBILE-SESSAO | Membro | BLOCKED | Confirmar/recusar escala no DEV exige sessão. SSO ativo. |
| EDI-RBAC | Editor | PASS | Teste já existente: editor não publica; publicador publica rascunho ainda não publicado. |
| EDI-UPLOAD | Editor | BLOCKED | Upload, rascunho e publicação no DEV exigem sessão. A espera de acesso deixa de ficar presa depois de 12s. |
| POR-MENU | Portal | PASS | Em 320 px o menu "Abrir menu" mostra Início, Quem somos e Agenda com âncoras `/#inicio`, `/#quem-somos` e `/#agenda`. |
| POR-ROTAS | Portal | PASS | `/agenda/` foi para `/#agenda` e `/quem-somos/` foi para `/#quem-somos`. Sem rolagem horizontal em 320, 390 e 1440. |
| POR-AGENDA | Portal | PASS | A agenda local mostrou quinta 20h, domingo manhã 10h e noite 19h. |
| POR-CONTRASTE | Portal | PASS | Os bronzes `#b48850`, `#af8553`, `#b8a07e`, `#758083` e `#9f7847` foram trocados por tons com razão acima de 4,5 no fundo claro. Medição de luminância, não auditoria automática completa. |
| POR-CARROSSEL | Portal | NOT_RUN | A faixa de próximos eventos depende de eventos publicados na API. Não havia massa nesta sessão. |
| POR-AO-VIVO | Portal | NOT_RUN | O controle "Assistir" apareceu no topo. A reprodução não foi aberta. |
| SAFARI-IPHONE | Transversal | BLOCKED | Não há iPhone nem WebKit de dispositivo nesta sessão. |
| DEV-PUBLICADO | Transversal | BLOCKED | Web DEV em 302 para SSO. MFA e proteção preservados. Nenhuma jornada autenticada foi declarada pronta. |

Suíte web: 619 passaram e 1 falhou. A falha é `ministry-home.test.tsx`, escala `esc-homens-01` datada em novembro de 2026, filtrada pelo mês corrente (dezembro de 2026). O arquivo não foi alterado nesta frente. Escalas ficam com a frente de ministérios.
