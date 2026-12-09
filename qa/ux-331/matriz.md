# Frente #331 — refino de frontend (DEV)

Base: `fix/dev-sonar-20261130` @ `4fac7266a1d987a7d812050dc52b5898b56726cb`.
Sem merge em `main` e sem promoção HML/PROD.

| ID | Perfil | Superfície | Resultado | Evidência |
| --- | --- | --- | --- | --- |
| SEC-01 | Secretaria | Busca e lista antes dos filtros avançados, filtros recolhidos | PASS | `ux-refinement-331.test.tsx` |
| SEC-02 | Secretaria | Estado vazio com limpar busca; alvo de 44 px; foco `#171717` | PASS | CSS + teste de ordem |
| PAS-01 | Pastoral | Indicador com número e legenda (carga, vazio, indisponível) | PASS | `pastoralIndicatorNote` |
| PAS-02 | Pastoral | Admin não vê pedidos de oração na mesa | PASS | render estático |
| MEM-01 | Membro | Minha escala antes das ações rápidas | PASS | `data-member-focus` |
| MEM-02 | Membro | Botões da escala desabilitados com “Aguarde…” | PASS | `MemberSpace` |
| EDI-01 | Editor | Etapa atual e publicação restrita sem permissão | PASS | `EditorialFlow` |
| EDI-02 | Publicador | Rótulo Publicar só com permissão | PASS | `data-publish="allowed"` |
| POR-01 | Portal | Carrossel com 7 eventos fictícios da API de QA, 1440/390/320 | PASS | capturas locais |
| POR-02 | Portal | Controle do carrossel sem alvo de 38 px | PASS | `public-live.module.css` |
| POR-03 | Portal | Capa e marca preservadas | PASS | captura da capa local |
| AUTH-UI | Secretaria, Pastoral, Membro, Editor | Percurso autenticado no navegador com conta de QA | BLOCKED | esta sessão não tem as contas fictícias nem o SSO da Vercel |
| SAFARI | Todos | iPhone físico / Safari | BLOCKED | sem aparelho |
| DEV-PUB | Portal publicado | Comparação visual no Preview protegido | BLOCKED | Preview responde 302 para SSO |
| HML-PROD | — | Promoção | NOT_RUN | fora do escopo |

Testes locais: 41 passed nos arquivos de mesa, portal, escala, site e refino. `tsc -p apps/web/tsconfig.json --noEmit` passou.

Conflito evitado: AppShell, Tesouraria, gestão de escalas e gestão de eventos não foram alterados. O CSS público do carrossel só ajusta alvo e foco. `MemberSpace` é a escala da pessoa, não o editor de escalas da #328.
