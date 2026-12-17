# Mapa de fechamento por perfil — 01/12/2026

Objetivo: listar, por perfil, o que **corrigir**, **atualizar** e **construir** antes de fechar o sistema e avançar para HML.

## Como esta auditoria foi feita

| Fonte | Resultado |
|---|---|
| DEV Web hospedado (`id-riacho1-web-hml-git-0d6b26-…vercel.app`) | **BLOCKED** — Vercel SSO (302). Sem sessão autorizada neste PC. |
| API QA (`id-riacho1-api-qa.vercel.app`) | `/ready` OK no SHA `5f32bb3`. Login das contas `*.demo@example.test` com senha padrão → **401** (sem `QA_DEMO_PASSWORD`). |
| API HML | Ainda no SHA `c2d45db` (sem as correções de segurança do `main`). |
| GitHub Pages | HTTP 200. |
| Painel local (branch DEV `fix/dev-sonar-20261130`) + Chrome real, 9 perfis, 1440×920 | Executado. API sintética com o mesmo RBAC do código. |
| Código, catálogo de regras, docs de aceite (#249 / pré-HML 23/11) | Cruzado com o painel. |

**Importante:** PASS local **não** substitui login autenticado no DEV hospedado. Produção e backups **não foram alterados**.

---

## Veredito curto

O sistema **não está pronto para fechar**. Há base forte de RBAC e telas por perfil, mas faltam:

1. **Validação autenticada no DEV hospedado** (SSO + senha QA).
2. **Integrações reais/sandbox** (Mercado Pago, SMTP, QR físico, bancos).
3. **Catálogo completo de regras** (14 no banco vs ~46 do plano).
4. **Correções de UX/robustez** encontradas nesta rodada (início quebra, convidado no `/app/`, Minha Conta frágil).
5. **Promoção ordenada** DEV → HML (com migrações) → produção.

---

## Perfis existentes (9 papéis de código)

| Perfil | Papel | Mesa / início esperado | Menu típico |
|---|---|---|---|
| Administrador | `PLATFORM_ADMIN` | Governança Ministerial | Pastoral, Secretaria, Conexão, Ministérios, Eventos, Tesouraria, Relatórios, Acessos, Gestão do Sistema, Mídia |
| Pastor | `PASTOR` | Mesa pastoral | Pastoral, Conexão, Ministérios, Eventos, Mídia (+ despesas / OC) |
| Secretaria | `SECRETARIA` | Mesa da secretaria | Secretaria, Ministérios, Eventos, Mídia, carteirinhas |
| Tesoureiro | `TESOURARIA` | Mesa da tesouraria | Tesouraria, Gestão de eventos |
| Líder de ministério | `LIDER_MINISTERIO` | Mesa da liderança | Conexão, Ministérios, Eventos (+ Meu Espaço) |
| Editor do site | `EDITOR_SITE` | Mesa de edição | Mídia e conteúdo |
| Publicador do site | `PUBLICADOR_SITE` | Mesa de publicação | Mídia e conteúdo |
| Membro / voluntário | `MEMBRO` | Seu espaço | Minha carteirinha, Minha escala, Eventos |
| Convidado | `CONVIDADO` | Minha área | Minha área, Eventos |

> **Líder de módulo**, **mentor** e **leitor de QR** existem como escopo/delegação, não como papel próprio no RBAC.

---

## Achados transversais (todos os perfis)

### Corrigir agora (P0 / P1)

| ID | O quê | Evidência | Ação |
|---|---|---|---|
| C1 | Início de Admin/Pastor/Secretaria **quebra** se `/notifications/priorities` vier incompleto (`data.pending` indefinido) | Chrome local: overlay Next.js em `WorkspacePriorities.tsx:60` | Mitigação já aplicada no working tree (`pending ?? []`, `teams ?? []`). Falta commit + garantir contrato da API sempre devolver arrays. |
| C2 | Convidado em `/app/` vê **“Seu perfil não tem acesso”** em vez de ir para `/app/convidado/` | Screenshot `CONVIDADO-app-.png` | Redirecionar `isMemberOnly` / convidado no boot do shell. |
| C3 | **Minha Conta** falha ou mostra banner de erro em vários perfis | Auditoria: Admin, Pastor, Secretaria, Tesouraria, Líder, Membro | Completar endpoints stubados na QA e tratar payload parcial no front. |
| C4 | DEV hospedado inacessível sem SSO Vercel | HTTP 302 → `vercel.com/sso-api` | Liberar sessão para o responsável ou desligar Protection só no projeto DEV (não HML/prod). |
| C5 | Contas demo da QA sem senha utilizável neste ambiente | `POST /auth/login` → `INVALID_CREDENTIALS` | Restaurar `QA_DEMO_PASSWORD` / reseed das personas sem tocar HML. |
| C6 | SonarCloud Quality Gate de `main` ainda **ERROR** (7 bugs de confiabilidade) | Gate `new_reliability_rating=3` | PR `fix/dev-sonar-20261130` (`924c2cf`) corrige; abrir PR → `main` **sem merge automático de HML** até aceite. |

### Atualizar

| ID | O quê | Ação |
|---|---|---|
| A1 | API HML parada em `c2d45db` | Publicar `48fb64d`/`924c2cf` na HML **só após** aceite DEV + migrate HML autorizado. |
| A2 | API QA em `5f32bb3` (atrás da ponta DEV) | Republicar QA no SHA candidata a fechamento. |
| A3 | Eventos de teste na agenda pública QA (7 futuros) | Limpar títulos de teste ou filtrar da agenda antes do aceite. |
| A4 | Documento de pré-HML (23/11) desatualizado vs branch atual | Atualizar SHA, migrações e matriz de personas neste fechamento. |

### Construir / completar

| ID | O quê | Escopo |
|---|---|---|
| B1 | Catálogo de regras: **14 chaves** no banco; plano fala em ~46 | Expandir só as que alteram comportamento real; não fingir edição em regra “documental”. |
| B2 | Mercado Pago sandbox + webhook | Eventos pagos, estorno, idempotência. |
| B3 | SMTP de teste (Hostinger) | Convite, QR por e-mail, recuperação de senha. |
| B4 | Check-in QR em celular físico | Android + iPhone; duplicidade, evento errado, pendente. |
| B5 | BRB/Sicoob live **ou** aceite formal de OFX/CSV como provisório | Sem declaração falsa de integração bancária. |
| B6 | PUSH / WhatsApp | Sandbox ou fora de escopo explícito. |
| B7 | Migrações HML (faltavam 16 em 23/11) | Backup → migrate → smoke; nunca no DB de produção sem GO. |
| B8 | E2E autenticado hospedado das 9 personas | Critério de GO do aceite pré-HML. |

---

## Mapa por perfil

### 1. Administrador (`PLATFORM_ADMIN`)

**O que já existe:** menu completo (Pastoral, Secretaria, Conexão, Ministérios, Eventos, Tesouraria, Relatórios, Acessos, Gestão do Sistema, Mídia); Gestão do Sistema com regras editáveis/protegidas/referência; Acessos; Relatórios.

**Corrigir**
- Crash do início (C1).
- Minha Conta (C3).
- Garantir que prioridades e indicadores não derrubem a home com payload parcial.

**Atualizar**
- Publicar SHA de fechamento em QA/DEV web.
- Fechar PR do Sonar e revalidar Quality Gate.

**Construir**
- Matriz negativa autenticada (outra igreja / outro ministério / IDOR).
- Trilha de auditoria visível nas ações de Gestão e Acessos (aceite pede evidência).

### 2. Pastor (`PASTOR`)

**O que já existe:** Mesa pastoral; Ordem do Culto; despesas (aprovação); ministérios; tesouraria (aprovação); mídia.

**Corrigir**
- Crash do início (C1).
- Confirmar que texto de pedido de oração **não** vaza no sino (já exigido no plano; retestar com conta real).

**Atualizar**
- Fluxo de aniversariantes + PDFs no DEV hospedado.

**Construir**
- Aceite autenticado: aprovar despesa → ver lançamento; OC com tags Pastor/Mídia; leitura de oração só autorizado.

### 3. Secretaria (`SECRETARIA`)

**O que já existe:** dashboard Secretaria; pessoas; admissões; indicadores; carteirinhas; ministérios.

**Corrigir**
- Crash do início (C1).
- Indicadores / Minha Conta com banner de falha nesta rodada.
- Pessoas e carteirinhas em estado vazio sem massa QA.

**Atualizar**
- Seed/massa `qacomp_` aplicada **só** no Neon QA (`br-twilight-bonus-…`).

**Construir**
- Ficha 360 completa com evidência (família, documentos, mapa).
- Carteirinha colorida + QR verificável ponta a ponta.
- Aniversários por vínculo (sem duplicar destinatário).

### 4. Tesoureiro (`TESOURARIA`)

**O que já existe:** Mesa da tesouraria; menu Tesouraria + Gestão de eventos; telas de contas/lançamentos.

**Corrigir**
- Minha Conta (C3).
- Estados vazios sem contas cadastradas — orientar onboarding.

**Atualizar**
- Importação OFX/CSV e conciliação no SHA atual da QA.

**Construir**
- Fluxo completo: lançar despesa → pastor aprova → extrato → conciliar → exportar PDF/Excel.
- Conta Pix da igreja + (se autorizado) Mercado Pago sandbox.
- Não declarar BRB/Sicoob live sem contrato.

### 5. Líder de ministério (`LIDER_MINISTERIO`)

**O que já existe:** Mesa da liderança; Conexão; Ministérios (escopo do grant); Eventos; Meu Espaço; sorteio/gerar mês (Louvor/Atmosfera na candidata DEV).

**Corrigir**
- Banner “Algumas informações não carregaram” no início / Conexão quando a API parcial falha.
- Escopo: líder de **um** ministério não opera cursos/igreja inteira (já corrigido no `main` de segurança; garantir na candidata DEV).

**Atualizar**
- Toolbar Escalas (Nova / Sortear|Gerar / Publicar) alinhada — PRs #321/#323.

**Construir**
- Aceite: gerar mês → rascunho → publicar → convites; substituição **sem** puxar de outro módulo.
- Líder de **módulo** (grant com módulo) com 403 fora do módulo.

### 6. Editor do site (`EDITOR_SITE`)

**O que já existe:** Mesa de edição; Mídia e conteúdo; sem Pastoral/Tesouraria/Acessos.

**Corrigir**
- Falso positivo de menu “Gestão” é o grupo **GESTÃO E CONTEÚDO** (rótulo confuso — renomear ou distinguir de Gestão do Sistema).
- Botão **Enviar foto** e storage real (PR #322 — persistência BLOB ainda não comprovada).

**Atualizar**
- Preview visual 320/390/768/1440 no DEV hospedado.

**Construir**
- Fluxo rascunho → revisão → publicação sem poder publicar se só for EDITOR (RBAC PUBLICADOR).

### 7. Publicador do site (`PUBLICADOR_SITE`)

**O que já existe:** Mesa de publicação; Mídia.

**Corrigir / construir**
- Mesmos pontos do editor + prova de que só PUBLICADOR (ou papéis staff) publica.
- Sem acesso a Pastoral/Tesouraria/Acessos (ok no menu local).

### 8. Membro / voluntário (`MEMBRO`)

**O que já existe (bom nesta rodada):** “Seu espaço”; Minha carteirinha / Minha escala / Eventos; próxima escala com status **A confirmar** e CTA **Responder à escala**; atalhos Disponibilidade e Trilha da Conexão.

**Corrigir**
- Erro JS `Cannot read properties of null (reading 'image')` na home do membro.
- Minha Conta com banner de falha.
- Checar inconsistência de data/hora exibida vs título do culto (ex.: “Culto Domingo 19h” em dia de semana).

**Atualizar**
- Destino pós-login unificado (PR #323).

**Construir**
- Aceitar/recusar escala com notificação.
- Inscrição em evento + QR do próprio ingresso por e-mail.
- Pedido de oração (`/app/pedir-oracao/`) estável (navegação abortou nesta rodada — retestar).

### 9. Convidado (`CONVIDADO`)

**O que já existe:** menu Minha área + Eventos; rota `/app/convidado/`.

**Corrigir**
- `/app/` nega acesso em vez de redirecionar (C2) — P0 de UX.
- Eventos com banner de erro nesta rodada.

**Construir**
- Criar conta convidado → login → inscrever → voltar ao mesmo evento.
- Garantir 403 em dados internos (Pastoral, Tesouraria, pessoas).

---

## Matriz resumo (fechar o sistema)

| Perfil | Painel local | DEV hospedado | Bloqueio principal para fechar |
|---|---|---|---|
| Admin | Parcial (crash início; rotas admin abrem) | BLOCKED SSO | C1 + SSO + senha QA + Gestão/Acessos com evidência |
| Pastor | Parcial (crash início) | BLOCKED | C1 + orações/despesas autenticados |
| Secretaria | Parcial (crash início) | BLOCKED | C1 + massa + Ficha 360 |
| Tesoureiro | OK estrutura | BLOCKED | Fluxo financeiro ponta a ponta + OFX |
| Líder | OK estrutura | BLOCKED | Mês Louvor/Atmosfera autenticado |
| Editor | OK estrutura | BLOCKED | Upload foto real |
| Publicador | OK estrutura | BLOCKED | Publicar vs só editar |
| Membro | Melhor evidência visual | BLOCKED | Aceite escala + eventos + conta |
| Convidado | Menu ok; `/app/` errado | BLOCKED | Redirect + inscrição |

---

## Ordem sugerida para fechar (sem tocar produção)

1. **Corrigir P0 de painel:** C1 (já mitigado), C2 (convidado), erros de Minha Conta / image null do membro.
2. **Destravar DEV hospedado:** SSO + `QA_DEMO_PASSWORD` + republicar QA/Web no SHA candidata.
3. **Rodar matriz autenticada das 9 personas** (este documento como checklist).
4. **Integrações sandbox** ou escopo reduzido **assinado** (MP, SMTP, QR).
5. **Sonar OK** no PR → `main`.
6. **GO explícito seu** → backup HML → migrate HML → publicar HML → smoke → só então produção.

---

## Evidências desta rodada

- Relatório JSON da varredura: `%TEMP%\persona-audit\report.json`
- Capturas por perfil/rota: `%TEMP%\persona-audit\*.png`
- Branch de trabalho: `fix/dev-sonar-20261130` (+ correção local de `WorkspacePriorities.tsx` ainda não commitada neste passo)
- Produção / backups: **intactos**
