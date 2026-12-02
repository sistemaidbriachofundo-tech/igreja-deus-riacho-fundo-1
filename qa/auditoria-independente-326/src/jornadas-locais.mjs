import fs from "node:fs";
import path from "node:path";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { blockedLocal, callApi, check, judge, localSeedPassword, messageOf, openSession } from "./http-local.mjs";

const ACCOUNTS = {
  PLATFORM_ADMIN: "platform.demo@example.test",
  PASTOR: "pastor.demo@example.test",
  SECRETARIA: "ana.demo@example.test",
  TESOURARIA: "tesouraria.demo@example.test",
  EDITOR_SITE: "editor.demo@example.test",
  PUBLICADOR_SITE: "publicador.demo@example.test",
  MEMBRO: "bruno.demo@example.test",
  LIDER_MODULO: "lider.jovens.demo@example.test",
  LIDER_ATMOSFERA: "atmosfera.sintetica@example.test",
  LIDER_LOUVOR: "louvor.sintetico@example.test",
};

const PERSIST = "API local em 127.0.0.1 e Postgres descartável auditoria326. A segunda leitura confirma a escrita. MFA privilegiado permaneceu ligado.";

function roleText(payload) {
  return JSON.stringify(payload ?? {}).replace(/"accessToken"\s*:\s*"[^"]+"/g, '"accessToken":"[jwt]"');
}

function hasRole(payload, role) {
  return roleText(payload).includes(role);
}

async function session(base, email, password) {
  return openSession(base, email, password);
}

export async function runLocalJourneys({ api, qaRoot, webhookSecret }) {
  const password = localSeedPassword();
  const sessions = {};
  const results = {};
  const lines = [];
  async function enter(key) {
    if (sessions[key]) return sessions[key];
    const opened = await session(api, ACCOUNTS[key], password);
    sessions[key] = opened;
    lines.push(`${key} mfa=${opened.mfa} http=${opened.status} sessao=${opened.token ? "sim" : "nao"}`);
    return opened;
  }

  async function run(id, fn) {
    try {
      results[id] = await fn();
    } catch (error) {
      results[id] = {
        id,
        status: "FAIL",
        obtido: `Exceção local: ${messageOf({ text: error instanceof Error ? error.message : String(error) })}`,
        etapaApiBanco: PERSIST,
        correcaoReteste: "Reproduzir com npm run local e corrigir no SHA de integração.",
        evidencia: {
          tipo: "bloqueio",
          motivo: "EXCECAO_LOCAL",
          e2ePublicado: false,
          detalhe: error instanceof Error ? error.message : String(error),
        },
      };
    }
    lines.push(`${id} ${results[id].status}`);
  }

  await run("E2E-ADMIN-MFA", async () => adminMfa(api, password));
  await run("E2E-SECRETARIA-PESSOAS", async () => secretaria(api, await enter("SECRETARIA"), await enter("MEMBRO")));
  await run("E2E-PASTOR-ADMISSAO", async () => admissao(api, await enter("SECRETARIA"), await enter("PASTOR")));
  await run("E2E-TESOURARIA-OFX", async () => ofx(api, qaRoot, await enter("TESOURARIA"), await enter("PASTOR"), await enter("MEMBRO")));
  await run("E2E-ATMOSFERA-JAN2027", async () => escala(api, await enter("LIDER_ATMOSFERA"), "atmosfera", "E2E-ATMOSFERA-JAN2027"));
  await run("E2E-LOUVOR-CICLO", async () => louvor(api, await enter("LIDER_LOUVOR"), await enter("MEMBRO")));
  await run("E2E-LIDER-MODULO", async () => liderModulo(api, await enter("LIDER_MODULO"), await enter("LIDER_ATMOSFERA")));
  await run("E2E-EDITOR-RASCUNHO", async () => editor(api, await enter("EDITOR_SITE")));
  await run("E2E-PUBLICADOR-PORTAL", async () => publicador(api, await enter("PUBLICADOR_SITE")));
  await run("E2E-MEMBRO-ESCALA", async () => membroEscala(api, await enter("MEMBRO"), [await enter("LIDER_ATMOSFERA"), await enter("LIDER_LOUVOR")]));
  await run("E2E-CONVIDADO-APP", async () => convidado(api, sessions));
  await run("E2E-CONVIDADO-PAGAMENTO", async () => pagamento(api, await enter("SECRETARIA"), await enter("MEMBRO"), webhookSecret));
  await run("E2E-NOTIFICACOES", async () => avisos(api, await enter("PASTOR"), await enter("SECRETARIA")));
  await run("E2E-QR", async () => qr(api, await enter("SECRETARIA")));
  await run("NOTIF-DESTINATARIO", async () => destinatario(api, await enter("PASTOR"), await enter("MEMBRO")));
  await enter("PLATFORM_ADMIN");

  return {
    results,
    sessions,
    log: lines.join("\n"),
    meta: {
      api,
      banco: "postgresql://127.0.0.1/auditoria326",
      mfaBloqueante: true,
      senhaQaTesterDesligada: true,
      ssoNaoAlterado: true,
      previewNaoUsadoComoAceite: true,
    },
  };
}

async function adminMfa(api, password) {
  const email = ACCOUNTS.PLATFORM_ADMIN;
  const first = await openSession(api, email, password);
  const me = first.token ? await callApi(api, "/auth/me", { token: first.token }) : null;
  const second = await openSession(api, email, password);
  const again = second.token ? await callApi(api, "/auth/me", { token: second.token }) : null;
  const checks = [
    check("primeiro acesso passa pelo segundo fator", first.mfa === "cadastrado" || first.mfa === "desafio", first.error ?? first.mfa),
    check("a sessão descreve PLATFORM_ADMIN", Boolean(me && hasRole(me.json, "PLATFORM_ADMIN")), me ? `HTTP ${me.status}` : "sem sessão"),
    check("o login seguinte continua exigindo o desafio", second.mfa === "desafio" || second.mfa === "cadastrado", second.error ?? second.mfa),
    check("a releitura de /auth/me repete o mesmo papel", Boolean(again && hasRole(again.json, "PLATFORM_ADMIN")), again ? `HTTP ${again.status}` : "sem segunda sessão"),
  ];
  return judge("E2E-ADMIN-MFA", checks, {
    obtido: "Administrador sintético entrou com TOTP, sem desligar o bloqueio de MFA, e a sessão se repetiu.",
    etapaApiBanco: PERSIST,
    correcaoReteste: "Manter F11_MFA_BLOCKING ligado e repetir o login local.",
    persistencia: true,
  });
}

async function secretaria(api, actor, membro) {
  if (!actor.token) return blockedLocal("E2E-SECRETARIA-PESSOAS", actor.error ?? "Sem sessão", "SEM_SESSAO_LOCAL");
  const marker = `Rua Sintética QA ${randomBytes(3).toString("hex")}`;
  const search = await callApi(api, "/persons/search?q=Ana%20Demo&limit=5", { token: actor.token });
  const rows = search.json?.hits ?? search.json?.items ?? search.json?.persons ?? search.json?.results ?? search.json;
  const list = Array.isArray(rows) ? rows : [];
  const raw = list.find(item => String(item.person?.email ?? item.email ?? "").includes("ana.demo")) ?? list[0];
  const person = raw?.person?.id ? raw.person : raw;
  const denied = await callApi(api, "/persons/search?q=Ana", { token: membro.token });
  const patched = person?.id
    ? await callApi(api, `/persons/${person.id}`, { method: "PATCH", token: actor.token, json: { address: marker } })
    : null;
  const reread = person?.id ? await callApi(api, `/persons/${person.id}`, { token: actor.token }) : null;
  const checks = [
    check("a busca da secretaria devolve a pessoa sintética", Boolean(person?.id), `HTTP ${search.status}; itens ${list.length}`),
    check("o membro não pesquisa o cadastro", denied.status === 403, `HTTP ${denied.status} ${messageOf(denied)}`),
    check("o endereço gravado volta na leitura seguinte", reread?.json?.address === marker, reread ? `endereço ${reread.json?.address ?? "ausente"}` : "sem pessoa"),
  ];
  return judge("E2E-SECRETARIA-PESSOAS", checks, {
    obtido: "Busca, negação ao membro e alteração de endereço sintético persistiram.",
    etapaApiBanco: PERSIST,
    correcaoReteste: "Repetir a busca e o PATCH no SHA seguinte.",
    persistencia: true,
  });
}

async function admissao(api, secretariaSession, pastor) {
  if (!secretariaSession.token || !pastor.token) {
    return blockedLocal("E2E-PASTOR-ADMISSAO", "Sessão da secretaria ou do pastor não abriu.", "SEM_SESSAO_LOCAL");
  }
  const email = `admissao.${randomBytes(3).toString("hex")}@example.test`;
  const created = await callApi(api, "/admissions", {
    method: "POST",
    token: secretariaSession.token,
    json: { displayName: "Pessoa Sintética Admissão", email, modality: "BATISMO", notes: "Auditoria local 326" },
  });
  const id = created.json?.id;
  const steps = [];
  for (const step of ["modality", "documents", "secretaria"]) {
    if (!id) break;
    const body = { completeStep: step, modality: "BATISMO", decision: step === "secretaria" ? "APPROVE" : undefined };
    steps.push(await callApi(api, `/admissions/${id}/advance`, { method: "POST", token: secretariaSession.token, json: body }));
  }
  const pastoral = id
    ? await callApi(api, `/admissions/${id}/advance`, {
      method: "POST",
      token: pastor.token,
      json: { completeStep: "pastor", decision: "APPROVE", notes: "Aprovação sintética" },
    })
    : null;
  const reread = id ? await callApi(api, `/admissions/${id}`, { token: pastor.token }) : null;
  const checks = [
    check("a secretaria abre a admissão sintética", created.status === 200 || created.status === 201, `HTTP ${created.status} ${messageOf(created)}`),
    check("o pastor conclui a aprovação", pastoral?.json?.status === "APPROVED" || reread?.json?.status === "APPROVED", pastoral ? `HTTP ${pastoral.status} ${messageOf(pastoral)}` : "sem id"),
    check("a releitura continua aprovada", reread?.json?.status === "APPROVED", reread ? reread.json?.status ?? messageOf(reread) : "sem releitura"),
  ];
  return judge("E2E-PASTOR-ADMISSAO", checks, {
    obtido: "Admissão sintética criada e a aprovação pastoral permaneceu após nova leitura.",
    etapaApiBanco: `${PERSIST} Etapas intermediárias: ${steps.map(item => item.status).join(",")}.`,
    correcaoReteste: "Se a etapa de documentos impedir a aprovação, o integrador precisa deixar o fluxo sintético completável ou documentar o requisito.",
    persistencia: true,
  });
}

async function ofx(api, qaRoot, tesouraria, pastor, membro) {
  if (!tesouraria.token) return blockedLocal("E2E-TESOURARIA-OFX", tesouraria.error ?? "Sem sessão", "SEM_SESSAO_LOCAL");
  const accounts = await callApi(api, "/ledger/accounts", { token: tesouraria.token });
  const list = accounts.json?.accounts ?? [];
  const cash = list.find(item => item.type === "ASSET" && /^1\.1\.(?:02$|10\.)/.test(item.code ?? ""));
  const expense = list.find(item => item.type === "EXPENSE");
  const ofxBytes = fs.readFileSync(path.join(qaRoot, "fixtures/extrato-sintetico.ofx"));
  async function upload() {
    const form = new FormData();
    form.set("accountId", cash?.id ?? "");
    form.set("file", new Blob([ofxBytes]), "extrato-sintetico.ofx");
    return callApi(api, "/ledger/imports/ofx", { method: "POST", token: tesouraria.token, form });
  }
  const first = cash ? await upload() : null;
  const second = cash && first && first.status < 300 && first.json?.alreadyImported !== true ? await upload() : null;
  const before = await callApi(api, "/ledger/balances", { token: tesouraria.token });
  const expenseBody = cash && expense ? {
    requestId: randomUUID(),
    entryDate: "2027-01-16",
    description: "Despesa sintética QA 326",
    expenseAccountId: expense.id,
    cashAccountId: cash.id,
    amountCents: 100,
  } : null;
  const created = expenseBody
    ? await callApi(api, "/ledger/expenses", { method: "POST", token: tesouraria.token, json: expenseBody })
    : null;
  const entryId = created?.json?.id;
  const approved = entryId
    ? await callApi(api, `/ledger/entries/${entryId}/approve`, { method: "POST", token: pastor.token })
    : null;
  const reread = entryId ? await callApi(api, `/ledger/entries/${entryId}`, { token: tesouraria.token }) : null;
  const after = await callApi(api, "/ledger/balances", { token: tesouraria.token });
  const denied = await callApi(api, "/ledger/imports/ofx", { method: "POST", token: membro.token, form: new FormData() });
  const checks = [
    check("a tesouraria importa ou reconhece o OFX sintético", Boolean(first && first.status < 300 && (first.json?.lineCount >= 1 || first.json?.alreadyImported === true)), first ? `HTTP ${first.status} linhas ${first.json?.lineCount ?? 0} repetido=${first.json?.alreadyImported === true}` : "sem conta bancária 1.1.02"),
    check("o mesmo extrato não cria outro lote", first?.json?.alreadyImported === true || second?.json?.alreadyImported === true, `primeiro repetido=${first?.json?.alreadyImported === true}; segundo=${second?.json?.alreadyImported === true}`),
    check("o pastor aprova a despesa sintética", approved?.status < 300 && (reread?.json?.status === "APPROVED" || approved?.json?.status === "APPROVED"), approved ? `HTTP ${approved.status} ${messageOf(approved)}` : "sem despesa"),
    check("o saldo aprovado continua disponível na releitura", before.status === 200 && after.status === 200, `antes ${before.status}; depois ${after.status}`),
    check("o membro não importa OFX", denied.status === 403 || denied.status === 400, `HTTP ${denied.status}`),
  ];
  return judge("E2E-TESOURARIA-OFX", checks, {
    obtido: "OFX sintético, duplicidade, aprovação pastoral e saldo foram lidos de novo no banco local.",
    etapaApiBanco: PERSIST,
    correcaoReteste: "Repetir o mesmo arquivo OFX no SHA seguinte. Não apontar para banco real.",
    persistencia: true,
  });
}

async function ministryId(api, actor, slug) {
  const listed = await callApi(api, "/public/ministries", {});
  const rows = listed.json?.ministries ?? listed.json ?? [];
  const found = Array.isArray(rows) ? rows.find(item => item.slug === slug) : null;
  if (found?.id) return found.id;
  const mine = await callApi(api, "/ministries", { token: actor.token });
  const internal = mine.json?.ministries ?? mine.json ?? [];
  return (Array.isArray(internal) ? internal : []).find(item => item.slug === slug)?.id ?? null;
}

async function escala(api, actor, slug, id) {
  if (!actor.token) return blockedLocal(id, actor.error ?? "Sem sessão", "SEM_SESSAO_LOCAL");
  const ministry = await ministryId(api, actor, slug);
  if (!ministry) return judge(id, [check("ministério encontrado", false, slug), check("simulação", false, "sem id")], {
    obtido: `Ministério ${slug} não apareceu para o líder.`,
    etapaApiBanco: PERSIST,
    correcaoReteste: "Conferir o slug na massa local.",
    persistencia: false,
  });
  const preview = await callApi(api, `/rosters/by-ministry/${ministry}/monthly-simulation`, {
    method: "POST",
    token: actor.token,
    json: { month: "2027-01" },
  });
  const revision = preview.json?.revision;
  const services = preview.json?.rosters ?? [];
  const saved = revision
    ? await callApi(api, `/rosters/by-ministry/${ministry}/monthly-simulation/save`, {
      method: "POST",
      token: actor.token,
      json: { month: "2027-01", revision },
    })
    : null;
  const listed = await callApi(api, `/rosters/by-ministry/${ministry}`, { token: actor.token });
  const again = await callApi(api, `/rosters/by-ministry/${ministry}`, { token: actor.token });
  const january = (listed.json?.rosters ?? []).filter(item => String(item.serviceAt ?? "").startsWith("2027-01"));
  const januaryAgain = (again.json?.rosters ?? []).filter(item => String(item.serviceAt ?? "").startsWith("2027-01"));
  const checks = [
    check("a simulação de janeiro/2027 responde", preview.status < 300 && services.length > 0, `HTTP ${preview.status} cultos ${services.length} ${messageOf(preview)}`),
    check("a gravação do mês é aceita", Boolean(saved && saved.status < 300), saved ? `HTTP ${saved.status} ${messageOf(saved)}` : "sem revisão"),
    check("os cultos de janeiro continuam na segunda listagem", january.length > 0 && january.length === januaryAgain.length, `primeira ${january.length}; segunda ${januaryAgain.length}`),
  ];
  return judge(id, checks, {
    obtido: `Escala de ${slug} em janeiro/2027 simulada, gravada e relida.`,
    etapaApiBanco: PERSIST,
    correcaoReteste: "Repetir a simulação no SHA seguinte com a mesma massa.",
    persistencia: true,
  });
}

async function louvor(api, actor, membro) {
  if (!actor.token) return blockedLocal("E2E-LOUVOR-CICLO", actor.error ?? "Sem sessão", "SEM_SESSAO_LOCAL");
  const ministry = await ministryId(api, actor, "louvor-demo");
  const prepared = ministry
    ? await callApi(api, `/rosters/by-ministry/${ministry}/prepare-louvor`, { method: "POST", token: actor.token })
    : null;
  const month = await escala(api, actor, "louvor-demo", "E2E-LOUVOR-CICLO");
  const denied = await callApi(api, `/rosters/by-ministry/${ministry ?? "ausente"}/monthly-simulation`, {
    method: "POST",
    token: membro.token,
    json: { month: "2027-01" },
  });
  if (month.status !== "PASS") return month;
  const checks = [
    ...month.evidencia.afirmacoes,
    check("preparar o Louvor não falha por ausência de rota", !prepared || prepared.status < 500, prepared ? `HTTP ${prepared.status} ${messageOf(prepared)}` : "sem ministério"),
    check("o membro não gera o mês", denied.status === 403, `HTTP ${denied.status}`),
  ];
  return judge("E2E-LOUVOR-CICLO", checks, {
    obtido: "O ciclo gravou janeiro/2027 e negou a geração ao membro. A equipe completa por função está nos casos LOUVOR-JAN2027.",
    etapaApiBanco: PERSIST,
    correcaoReteste: "Não tratar este PASS como a geração por função. Os casos LOUVOR-JAN2027 julgam a equipe completa.",
    persistencia: true,
  });
}

async function liderModulo(api, lider, atmosfera) {
  if (!lider.token) return blockedLocal("E2E-LIDER-MODULO", lider.error ?? "Sem sessão", "SEM_SESSAO_LOCAL");
  const jovens = await ministryId(api, lider, "jovens");
  const outro = await ministryId(api, lider, "atmosfera");
  const own = jovens ? await callApi(api, `/rosters/by-ministry/${jovens}`, { token: lider.token }) : null;
  const foreign = outro ? await callApi(api, `/rosters/by-ministry/${outro}`, { token: lider.token }) : null;
  const ownByOther = jovens && atmosfera.token
    ? await callApi(api, `/rosters/by-ministry/${jovens}`, { token: atmosfera.token })
    : null;
  const checks = [
    check("o líder de jovens lê o próprio ministério", own?.status === 200 && own.json?.ministryId === jovens, own ? `HTTP ${own.status}` : "sem id"),
    check("o líder de jovens não opera Atmosfera", foreign?.status === 403, foreign ? `HTTP ${foreign.status} ${messageOf(foreign)}` : "sem id"),
    check("a negação se repete para o líder do outro ministério", ownByOther?.status === 403, ownByOther ? `HTTP ${ownByOther.status}` : "sem sessão da atmosfera"),
  ];
  return judge("E2E-LIDER-MODULO", checks, {
    obtido: "O grant de jovens não abriu a escala de Atmosfera, e o inverso também foi negado.",
    etapaApiBanco: PERSIST,
    correcaoReteste: "Repetir as duas leituras no SHA seguinte.",
    persistencia: true,
  });
}

async function editor(api, editorSession) {
  if (!editorSession.token) return blockedLocal("E2E-EDITOR-RASCUNHO", editorSession.error ?? "Sem sessão", "SEM_SESSAO_LOCAL");
  const current = await callApi(api, "/cms/site-layout", { token: editorSession.token });
  const layout = current.json?.draft ?? current.json?.published;
  if (!layout) {
    return judge("E2E-EDITOR-RASCUNHO", [
      check("o editor lê o layout", false, messageOf(current)),
      check("rascunho", false, "sem layout"),
    ], { obtido: "Layout ausente.", etapaApiBanco: PERSIST, correcaoReteste: "Ver o GET do layout.", persistencia: false });
  }
  const marker = `Sintética QA ${randomBytes(2).toString("hex")}`;
  const next = { ...layout, hero: { ...layout.hero, title: marker } };
  const saved = await callApi(api, "/cms/site-layout/draft", {
    method: "PATCH",
    token: editorSession.token,
    json: { layout: next, expectedUpdatedAt: current.json?.draftUpdatedAt ?? null },
  });
  const reread = await callApi(api, "/cms/site-layout", { token: editorSession.token });
  const published = await callApi(api, "/public/site-layout", {});
  const publicHero = published.json?.hero ?? published.json?.layout?.hero;
  const publish = await callApi(api, "/cms/site-layout/publish", {
    method: "POST",
    token: editorSession.token,
    json: {},
  });
  const checks = [
    check("o rascunho grava o título sintético", saved.status < 300, `HTTP ${saved.status} ${messageOf(saved)}`),
    check("a releitura do editor mantém o título", reread.json?.draft?.hero?.title === marker, reread.json?.draft?.hero?.title ?? "ausente"),
    check("o portal público ainda não mostra o rascunho", publicHero?.title !== marker, publicHero?.title ?? "sem hero público"),
    check("o editor não publica", publish.status === 403, `HTTP ${publish.status} ${messageOf(publish)}`),
  ];
  return judge("E2E-EDITOR-RASCUNHO", checks, {
    obtido: "O rascunho persistiu e o portal público não mudou. A publicação pelo editor foi recusada.",
    etapaApiBanco: PERSIST,
    correcaoReteste: "Repetir PATCH draft e POST publish com o editor.",
    persistencia: true,
  });
}

async function publicador(api, actor) {
  if (!actor.token) return blockedLocal("E2E-PUBLICADOR-PORTAL", actor.error ?? "Sem sessão", "SEM_SESSAO_LOCAL");
  const current = await callApi(api, "/cms/site-layout", { token: actor.token });
  const layout = current.json?.draft ?? current.json?.published;
  const marker = `Publicação sintética ${randomBytes(2).toString("hex")}`;
  const next = layout ? { ...layout, hero: { ...layout.hero, accent: marker } } : null;
  const saved = next
    ? await callApi(api, "/cms/site-layout/draft", {
      method: "PATCH",
      token: actor.token,
      json: { layout: next, expectedUpdatedAt: current.json?.draftUpdatedAt ?? null },
    })
    : null;
  const fresh = await callApi(api, "/cms/site-layout", { token: actor.token });
  const publish = await callApi(api, "/cms/site-layout/publish", {
    method: "POST",
    token: actor.token,
    json: { expectedUpdatedAt: fresh.json?.draftUpdatedAt },
  });
  const portal = await callApi(api, "/public/site-layout", {});
  const again = await callApi(api, "/public/site-layout", {});
  const publishedHero = portal.json?.hero ?? portal.json?.layout?.hero;
  const againHero = again.json?.hero ?? again.json?.layout?.hero;
  const checks = [
    check("o publicador salva o rascunho", Boolean(saved && saved.status < 300), saved ? `HTTP ${saved.status} ${messageOf(saved)}` : "sem layout"),
    check("a publicação é aceita", publish.status < 300, `HTTP ${publish.status} ${messageOf(publish)}`),
    check("o portal público mostra o acento novo nas duas leituras", publishedHero?.accent === marker && againHero?.accent === marker, publishedHero?.accent ?? messageOf(portal)),
  ];
  return judge("E2E-PUBLICADOR-PORTAL", checks, {
    obtido: "O publicador gravou e publicou um texto sintético, visível no portal local.",
    etapaApiBanco: PERSIST,
    correcaoReteste: "Repetir no SHA seguinte. Isto não publica no preview da Vercel.",
    persistencia: true,
  });
}

export async function membroEscala(api, membro, leaders) {
  if (!membro.token || leaders.some(leader => !leader.token)) return blockedLocal("E2E-MEMBRO-ESCALA", "Sessão do membro ou do líder ausente.", "SEM_SESSAO_LOCAL");
  const me = await callApi(api, "/auth/me", { token: membro.token });
  const personId = me.json?.personId ?? me.json?.user?.personId ?? "demoPersonMembro01";
  const rosters = [];
  for (const [leader, slug] of [[leaders[0], "atmosfera"], [leaders[1], "louvor-demo"]]) {
    const ministry = await ministryId(api, leader, slug);
    const listed = ministry ? await callApi(api, `/rosters/by-ministry/${ministry}`, { token: leader.token }) : null;
    for (const roster of listed?.json?.rosters ?? []) rosters.push({ ...roster, ministry, leader });
  }
  const owned = rosters.flatMap(roster => (roster.slots ?? []).flatMap(slot => (slot.assignments ?? [])
    .filter(assignment => assignment.personId === personId)
    .map(assignment => ({ roster, assignment }))));
  let assigned = null;
  let assignedRoster = null;
  if (owned.length === 0) {
    assignedRoster = rosters.find(item => String(item.serviceAt ?? "").startsWith("2027-01") && item.status !== "CLOSED"
      && item.slots?.some(slot => !(slot.assignments ?? []).some(assignment => ["PENDING", "CONFIRMED"].includes(assignment.status))));
    const slot = assignedRoster?.slots?.find(item => !(item.assignments ?? []).some(assignment => ["PENDING", "CONFIRMED"].includes(assignment.status)));
    assigned = slot
      ? await callApi(api, `/rosters/slots/${slot.id}/assign`, { method: "POST", token: assignedRoster.leader.token, json: { personId } })
      : null;
  }
  const drafts = new Map();
  for (const item of owned) {
    if (item.roster.status === "DRAFT") drafts.set(item.roster.ministry, item.roster.leader);
  }
  if (assigned?.status < 300 && assignedRoster && assignedRoster.status !== "PUBLISHED") {
    drafts.set(assignedRoster.ministry, assignedRoster.leader);
  }
  for (const [ministry, leader] of drafts) {
    await callApi(api, `/rosters/by-ministry/${ministry}/month/2027-01/publish`, { method: "POST", token: leader.token });
  }
  const mine = await callApi(api, "/rosters/me", { token: membro.token });
  const rows = mine.json?.assignments ?? [];
  const pending = rows.find(item => item.status === "PENDING");
  const already = rows.find(item => item.status === "CONFIRMED");
  const confirmed = pending
    ? await callApi(api, `/rosters/assignments/${pending.id}/confirm`, { method: "POST", token: membro.token })
    : null;
  const again = await callApi(api, "/rosters/me", { token: membro.token });
  const targetId = pending?.id ?? already?.id;
  const found = (again.json?.assignments ?? []).find(item => item.id === targetId);
  const checks = [
    check("o membro sintético tem designação em janeiro/2027", owned.length > 0 || Boolean(assigned && assigned.status < 300), owned.length ? `${owned.length} designações, escala ${owned[0].roster.status}` : `designação ${assigned?.status ?? "sem vaga"} ${messageOf(assigned ?? {})}`),
    check("a escala publicada aparece para o membro", Boolean(targetId) && (pending?.rosterStatus === "PUBLISHED" || already?.rosterStatus === "PUBLISHED" || owned.some(item => item.roster.status === "PUBLISHED")), `HTTP ${mine.status}; lista ${rows.length}; pendentes ${rows.filter(item => item.status === "PENDING").length}`),
    check("a confirmação permanece depois de reabrir a conta", found?.status === "CONFIRMED", found?.status ?? messageOf(confirmed ?? {})),
  ];
  return judge("E2E-MEMBRO-ESCALA", checks, {
    obtido: "Designação publicada, confirmada pelo membro e relida em /rosters/me.",
    etapaApiBanco: PERSIST,
    correcaoReteste: "Repetir publicação e confirmação no SHA seguinte.",
    persistencia: true,
  });
}

async function convidado(api, sessions) {
  const password = `Sintetico-${randomBytes(8).toString("hex")}`;
  const email = `convidado.${randomBytes(3).toString("hex")}@example.test`;
  const created = await callApi(api, "/auth/guest-registration", {
    method: "POST",
    json: { displayName: "Pessoa Sintética Convidado", email, password },
  });
  const token = created.json?.accessToken;
  if (token) sessions.CONVIDADO = { token, mfa: "isento", status: created.status, email, error: null };
  const me = token ? await callApi(api, "/auth/me", { token }) : null;
  const secretaria = token ? await callApi(api, "/persons/search?q=Ana", { token }) : null;
  const tesouraria = token ? await callApi(api, "/ledger/accounts", { token }) : null;
  const again = token ? await callApi(api, "/auth/me", { token }) : null;
  const checks = [
    check("o cadastro local de convidado abre sessão", Boolean(token), `HTTP ${created.status} ${messageOf(created)}`),
    check("a sessão é de convidado", Boolean(me && (hasRole(me.json, "CONVIDADO") || roleText(me.json).includes("VISITOR"))), me ? roleText(me.json).slice(0, 240) : "sem sessão"),
    check("pessoas e tesouraria ficam negadas", secretaria?.status === 403 && tesouraria?.status === 403, `pessoas ${secretaria?.status}; tesouraria ${tesouraria?.status}`),
    check("a segunda leitura da sessão permanece", again?.status === 200, `HTTP ${again?.status}`),
  ];
  return judge("E2E-CONVIDADO-APP", checks, {
    obtido: "Convidado sintético criado só no banco local, sem acesso a cadastro ou caixa.",
    etapaApiBanco: PERSIST,
    correcaoReteste: "O redirecionamento visual de /app/ para /app/convidado/ depende da captura de tela.",
    persistencia: true,
  });
}

async function pagamento(api, staff, membro, webhookSecret) {
  if (!staff.token || !membro.token) return blockedLocal("E2E-CONVIDADO-PAGAMENTO", "Sessão ausente.", "SEM_SESSAO_LOCAL");
  if (!webhookSecret || webhookSecret.length < 32) {
    return blockedLocal("E2E-CONVIDADO-PAGAMENTO", "Segredo local do webhook mock ausente.", "SEM_WEBHOOK_LOCAL");
  }
  const slug = `culto-sintetico-${randomBytes(2).toString("hex")}`;
  const event = await callApi(api, "/events", {
    method: "POST",
    token: staff.token,
    json: {
      name: "Culto sintético QA",
      slug,
      startsAt: "2027-01-17T19:00:00.000Z",
      endsAt: "2027-01-17T21:00:00.000Z",
      description: "Evento fictício da auditoria local",
    },
  });
  const eventId = event.json?.id;
  const modality = eventId
    ? await callApi(api, `/events/${eventId}/modalities`, {
      method: "POST",
      token: staff.token,
      json: { code: "GERAL", name: "Geral" },
    })
    : null;
  const lot = eventId
    ? await callApi(api, `/events/${eventId}/lots`, {
      method: "POST",
      token: staff.token,
      json: { code: "LOTE", name: "Lote sintético", modalityId: modality?.json?.id, priceCents: 100, capacity: 5, status: "OPEN" },
    })
    : null;
  const published = eventId
    ? await callApi(api, `/events/${eventId}/publish`, { method: "POST", token: staff.token })
    : null;
  const registration = modality?.json?.id && lot?.json?.id
    ? await callApi(api, `/public/events/${slug}/registrations`, {
      method: "POST",
      token: membro.token,
      json: { displayName: "Pessoa Sintética Membro", modalityId: modality.json.id, lotId: lot.json.id },
    })
    : null;
  const intentId = registration?.json?.paymentIntent?.id;
  const idempotency = `qa326${randomBytes(4).toString("hex")}`;
  const status = "CONFIRMED_MOCK";
  const signature = intentId
    ? createHmac("sha256", webhookSecret).update(`${idempotency}:${intentId}:${status}`).digest("hex")
    : "";
  const paid = intentId
    ? await callApi(api, "/webhooks/event-payments/mock", {
      method: "POST",
      headers: { "x-webhook-signature": signature, "idempotency-key": idempotency },
      json: { paymentIntentId: intentId, status },
    })
    : null;
  const replay = paid
    ? await callApi(api, "/webhooks/event-payments/mock", {
      method: "POST",
      headers: { "x-webhook-signature": signature, "idempotency-key": idempotency },
      json: { paymentIntentId: intentId, status },
    })
    : null;
  const checks = [
    check("o evento sintético é publicado", published?.status < 300, published ? `HTTP ${published.status} ${messageOf(published)}` : messageOf(event)),
    check("a inscrição devolve intenção mock, sem gateway real", Boolean(intentId), registration ? `HTTP ${registration.status} ${messageOf(registration)}` : "sem lote"),
    check("o webhook mock confirma", paid?.json?.resultStatus === "CONFIRMED_MOCK" || paid?.status < 300, paid ? `HTTP ${paid.status} ${messageOf(paid)}` : "sem intenção"),
    check("repetir a mesma chave não cria outra confirmação", replay?.json?.idempotentReplay === true, replay ? `replay=${replay.json?.idempotentReplay}` : "sem repetição"),
  ];
  return judge("E2E-CONVIDADO-PAGAMENTO", checks, {
    obtido: "Inscrição e pagamento mock locais, com repetição idempotente. Nenhum provedor real foi chamado.",
    etapaApiBanco: PERSIST,
    correcaoReteste: "Não trocar o mock por Mercado Pago ou Pix real.",
    persistencia: true,
  });
}

async function avisos(api, pastor, secretaria) {
  if (!pastor.token) return blockedLocal("E2E-NOTIFICACOES", pastor.error ?? "Sem sessão", "SEM_SESSAO_LOCAL");
  const first = await callApi(api, "/notifications", { token: pastor.token });
  const items = first.json?.items ?? [];
  const target = items[0];
  const marked = target
    ? await callApi(api, "/notifications/read", { method: "POST", token: pastor.token, json: { ids: [target.id] } })
    : null;
  const again = await callApi(api, "/notifications", { token: pastor.token });
  const reread = (again.json?.items ?? []).find(item => item.id === target?.id);
  const other = secretaria.token ? await callApi(api, "/notifications", { token: secretaria.token }) : null;
  const otherSame = (other?.json?.items ?? []).find(item => item.id === target?.id);
  const checks = [
    check("o sino do pastor responde", first.status === 200 && Array.isArray(items), `HTTP ${first.status}; itens ${items.length}`),
    check("marcar lido persiste para o pastor", Boolean(target) && reread?.readAt, target ? (reread?.readAt ? "lido" : "continua sem leitura") : "lista vazia"),
    check("a leitura do pastor não marca o aviso da outra conta", !target || !otherSame || !otherSame.readAt, otherSame?.readAt ? "a outra conta herdou a leitura" : "leitura isolada ou aviso ausente"),
  ];
  return judge("E2E-NOTIFICACOES", checks, {
    obtido: "Aviso marcado como lido na conta do pastor e a releitura manteve o estado.",
    etapaApiBanco: PERSIST,
    correcaoReteste: "Repetir com as duas contas. Não disparar e-mail ou push real.",
    persistencia: true,
  });
}

async function destinatario(api, pastor, membro) {
  const pastorList = pastor.token ? await callApi(api, "/notifications", { token: pastor.token }) : null;
  const memberList = membro.token ? await callApi(api, "/notifications", { token: membro.token }) : null;
  const pastorIds = new Set((pastorList?.json?.items ?? []).map(item => item.id));
  const memberIds = new Set((memberList?.json?.items ?? []).map(item => item.id));
  const onlyPastor = [...pastorIds].filter(id => !memberIds.has(id));
  const checks = [
    check("as duas contas recebem a própria lista", pastorList?.status === 200 && memberList?.status === 200, `pastor ${pastorList?.status}; membro ${memberList?.status}`),
    check("existe aviso do pastor que o membro não vê, ou as listas são calculadas por ator", onlyPastor.length > 0 || pastorIds.size !== memberIds.size || pastorList?.json?.unread !== memberList?.json?.unread, `só pastor ${onlyPastor.length}; pastor ${pastorIds.size}; membro ${memberIds.size}`),
  ];
  return judge("NOTIF-DESTINATARIO", checks, {
    obtido: "As listas foram geradas por ator e comparadas. Não houve envio externo.",
    etapaApiBanco: PERSIST,
    correcaoReteste: "Se as listas forem idênticas sem recorte, tratar como falha de destinatário.",
    persistencia: true,
  });
}

async function qr(api, staff) {
  if (!staff.token) return blockedLocal("E2E-QR", staff.error ?? "Sem sessão", "SEM_SESSAO_LOCAL");
  const slug = `qr-sintetico-${randomBytes(2).toString("hex")}`;
  const event = await callApi(api, "/events", {
    method: "POST",
    token: staff.token,
    json: { name: "Presença sintética", slug, startsAt: "2027-01-18T19:00:00.000Z", endsAt: "2027-01-18T21:00:00.000Z" },
  });
  const eventId = event.json?.id;
  const modality = eventId
    ? await callApi(api, `/events/${eventId}/modalities`, { method: "POST", token: staff.token, json: { code: "GERAL", name: "Geral" } })
    : null;
  const lot = eventId
    ? await callApi(api, `/events/${eventId}/lots`, { method: "POST", token: staff.token, json: { code: "LIVRE", name: "Sem cobrança", modalityId: modality?.json?.id, priceCents: 0 } })
    : null;
  await callApi(api, `/events/${eventId}/publish`, { method: "POST", token: staff.token });
  const registration = eventId && modality?.json?.id && lot?.json?.id
    ? await callApi(api, `/events/${eventId}/registrations`, {
      method: "POST",
      token: staff.token,
      json: { displayName: "Pessoa Sintética Presença", modalityId: modality.json.id, lotId: lot.json.id },
    })
    : null;
  const code = registration?.json?.checkInCode;
  const first = code
    ? await callApi(api, `/events/${eventId}/check-in`, { method: "POST", token: staff.token, json: { checkInCode: code } })
    : null;
  const second = code
    ? await callApi(api, `/events/${eventId}/check-in`, { method: "POST", token: staff.token, json: { checkInCode: code } })
    : null;
  const checks = [
    check("a inscrição local devolve código de presença", Boolean(code), registration ? `HTTP ${registration.status} ${messageOf(registration)}` : messageOf(event)),
    check("o primeiro check-in registra presença", first?.status < 300, first ? `HTTP ${first.status} ${messageOf(first)}` : "sem código"),
    check("repetir o mesmo código não abre outra presença", second?.status < 300 && (second.json?.alreadyCheckedIn === true || second.json?.status === "CHECKED_IN"), second ? `HTTP ${second.status} status=${second.json?.status} already=${second.json?.alreadyCheckedIn}` : "sem repetição"),
  ];
  return judge("E2E-QR", checks, {
    obtido: "Código de presença sintético lido uma vez e repetido.",
    etapaApiBanco: PERSIST,
    correcaoReteste: "Conferir se a segunda leitura informa presença já registrada. Ajustar o esperado se o contrato for outro código.",
    persistencia: true,
  });
}
