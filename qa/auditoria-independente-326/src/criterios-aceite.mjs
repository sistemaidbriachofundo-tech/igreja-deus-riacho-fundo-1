import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import { randomBytes, randomUUID } from "node:crypto";
import { blockedLocal, callApi, check, judge, localSeedPassword, messageOf } from "./http-local.mjs";
import {
  externalAbsenceVerdict, publishedSessionVerdict, spreadsheetVerdict,
  syntheticRecipientVerdict, trackMutationVerdict, twoBirthdayVerdict, whatsappIntegrationVerdict, whatsappVerdict,
} from "./criterios-classificacao.mjs";

const PERSIST = "API em 127.0.0.1 e Postgres descartável. A segunda leitura confirma a escrita. MFA privilegiado permaneceu ligado. Nenhum WhatsApp, e-mail ou pagamento saiu da máquina.";
const REGION_17 = { id: 17, name: "Riacho Fundo I", latitude: -15.89463, longitude: -48.00568 };
const MOMENTS = [
  "Vídeo Prelúdio",
  "Louvor e Adoração",
  "Momento de Acolher",
  "IDB News",
  "Generosidade",
  "Ministério de Louvor / Generosidade",
  "Pregação e Ministração",
  "Oração pelas Famílias / Bênção Apostólica",
  "Instrumental de Despedida",
];

const DEFINITIONS = [
  ["CRIT-RBAC-CAIXA-CRUZADO", "LIDER_MINISTERIO", "/ministries/:id/financial-summary", "P0", "Caixa de outro ministério negado na API"],
  ["CRIT-RBAC-CAIXA-PROPRIO", "LIDER_MINISTERIO", "/ministries/:id/financial-summary", "P0", "Caixa, entradas e despesas do próprio ministério"],
  ["CRIT-RBAC-MEMBROS-CRUZADO", "LIDER_MINISTERIO", "/ministry-scope/:id/formal-memberships", "P0", "Equipe de outro ministério negada na API"],
  ["CRIT-RBAC-URL-OUTRO", "LIDER_LOUVOR", "/app/ministerios/", "P0", "URL direta do outro ministério não abre a equipe"],
  ["CRIT-ESCALA-EVENTO-PROPRIA", "LIDER_LOUVOR", "/rosters/by-event/:eventId", "P0", "Escala do próprio ministério no evento"],
  ["CRIT-ESCALA-EVENTO-CRUZADA", "LIDER_ATMOSFERA", "/rosters/by-event/:eventId", "P0", "Outro líder e o líder sem inscrições do evento"],
  ["CRIT-ESCALA-EVENTO-UI", "LIDER_LOUVOR", "/app/ministerios/", "P0", "A escala do evento não cai na gestão de eventos"],
  ["CRIT-ACORDEAO", "PLATFORM_ADMIN", "/app/acessos/", "P1", "Menus recolhidos e acordeão exclusivo"],
  ["CRIT-COMPROVANTES", "TESOURARIA", "/app/tesouraria/", "P1", "Comprovante abre, fecha e devolve o foco"],
  ["CRIT-LITURGIA-PLANILHA", "PASTOR", "/app/pastoral/ordem-de-culto/", "P1", "Planilha original da ordem de culto"],
  ["CRIT-LITURGIA-RIACHO", "PASTOR", "/service-orders/planning/preview", "P1", "Liturgia de Riacho presente no repositório"],
  ["CRIT-NIVER-LISTA", "SECRETARIA", "/app/secretaria/aniversariantes/", "P1", "Aniversariantes da fixture, filtro e contato"],
  ["CRIT-NIVER-AVISO", "SECRETARIA", "/reports/birthday-notices/run", "P1", "Aviso interno a pastor, secretaria e líder"],
  ["CRIT-NIVER-DOIS-DIA", "PASTOR", "/reports/birthday-notices/run", "P1", "Pastor recebe só o outro aniversariante, não a si"],
  ["CRIT-NIVER-WHATSAPP", "SECRETARIA", "/app/secretaria/aniversariantes/", "P1", "WhatsApp fora de escopo por decisão de 03/12; canal oficial é o aplicativo"],
  ["CRIT-NIVER-FORJAVEL", "SECRETARIA", "/reports/birthday-whatsapp", "P0", "Spoof recusado; fixture só em DEV ou QA"],
  ["CRIT-MAPA-GEOCODIGO-REAL", "SECRETARIA", "/reports/membership-map", "P0", "Geocódigo real não implementado e sem coordenada inventada"],
  ["CRIT-MAPA-REGEX", "SECRETARIA", "/reports/membership-map", "P0", "Fixture só com proveniência explícita, sem regex e sem coordenada"],
  ["CRIT-MAPA-REGIAO", "SECRETARIA", "/reports/membership-map", "P1", "Cobertura por região e endereço não localizado"],
  ["CRIT-MAPA-TELA", "SECRETARIA", "/app/secretaria/pessoas/mapa/", "P1", "Mapa interativo sem coordenada de casa"],
  ["CRIT-TRILHAS-BUSCA", "PASTOR", "/app/conexao/", "P1", "Busca, matrícula e paginação da trilha"],
  ["CRIT-TRILHAS-SECRETARIA", "SECRETARIA", "/discipleship/tracks", "P1", "Secretaria consulta Conexões e Trilhas"],
  ["CRIT-TRILHAS-MUTACAO", "SECRETARIA", "/discipleship/tracks", "P0", "Secretaria matricula e atualiza; não cria trilha, etapa nem mentor"],
  ["CRIT-GRUPOS-SECRETARIA", "SECRETARIA", "/small-groups", "P0", "Secretaria não administra grupos de amizade"],
  ["CRIT-TRILHAS-AUTOINSCRICAO", "MEMBRO", "/discipleship/me/connection", "P1", "Autoinscrição da Trilha da Conexão"],
  ["CRIT-GRUPOS-PUBLICO", "PORTAL", "/", "P1", "Grupos no portal sem endereço residencial"],
  ["CRIT-GRUPOS-FLUXO", "CONVIDADO", "/app/convidado/", "P1", "Pedido de participação e decisão da liderança"],
  ["CRIT-SESSAO-PUBLICADA", "TRANSVERSAL", "/app/", "P0", "Sessão do DEV publicado"],
];

export function acceptancePlaceholders() {
  return DEFINITIONS.map(([id, persona, rota, severidade, funcao]) => ({
    id,
    persona,
    rota,
    funcao,
    modulo: "criterio-aceite",
    severidade,
    jornadaObrigatoria: id !== "CRIT-NIVER-WHATSAPP" && id !== "CRIT-NIVER-FORJAVEL",
    classe: "criterio-aceite",
    esperado: funcao,
    obtido: "Ainda não executado neste processo.",
    status: "BLOCKED",
    evidencia: { tipo: "bloqueio", motivo: "AGUARDANDO_EXECUCAO_LOCAL", e2ePublicado: false, detalhe: funcao },
    etapaApiBanco: "não executada",
    correcaoReteste: "Executar com Postgres descartável neste SHA.",
  }));
}

function done(id, checks, obtido, reteste) {
  return judge(id, checks, {
    obtido,
    etapaApiBanco: PERSIST,
    correcaoReteste: reteste,
    persistencia: true,
    classe: "criterio-aceite",
  });
}

function foraDeEscopo(id, obtido, motivo, checks) {
  return {
    id,
    status: "FORA_DE_ESCOPO",
    obtido,
    etapaApiBanco: PERSIST,
    correcaoReteste: "Não reabrir WhatsApp. O canal oficial é a notificação interna e o push com opt-in.",
    classe: "criterio-aceite",
    evidencia: {
      tipo: "bloqueio",
      motivo,
      e2ePublicado: false,
      detalhe: obtido,
      afirmacoes: checks,
      persistencia: false,
    },
  };
}

function blockedObserved(id, obtido, motivo, checks) {
  return {
    id,
    status: "BLOCKED",
    obtido,
    etapaApiBanco: PERSIST,
    correcaoReteste: "Não marcar PASS sem provedor real autorizado. Não transmitir dado a terceiros.",
    classe: "criterio-aceite",
    evidencia: {
      tipo: "bloqueio",
      motivo,
      e2ePublicado: false,
      detalhe: obtido,
      afirmacoes: checks,
      persistencia: false,
    },
  };
}

export async function runAcceptanceCriteria({ api, productRoot, databaseUrl, webUrl, sessions, outDir }) {
  const results = {};
  const lines = [];
  async function run(id, fn) {
    try {
      results[id] = await fn();
    } catch (error) {
      results[id] = blockedLocal(id, `Exceção local: ${error instanceof Error ? error.message : String(error)}`, "EXCECAO_LOCAL");
      results[id].status = "FAIL";
      results[id].etapaApiBanco = PERSIST;
    }
    lines.push(`${id} ${results[id].status}`);
  }
  const published = publishedSessionVerdict();
  results["CRIT-SESSAO-PUBLICADA"] = blockedLocal("CRIT-SESSAO-PUBLICADA", published.obtido, published.motivo);
  lines.push("CRIT-SESSAO-PUBLICADA BLOCKED");

  if (!databaseUrl || !sessions?.LIDER_LOUVOR?.token) {
    for (const [id] of DEFINITIONS) {
      if (!results[id]) results[id] = blockedLocal(id, "Sessão ou Postgres local ausente.", "SEM_SESSAO_LOCAL");
    }
    return { results, log: lines.concat("criterios sem sessão").join("\n") };
  }

  const ctx = await prepare(api, productRoot, databaseUrl, sessions);
  lines.push(ctx.note);
  await run("CRIT-RBAC-CAIXA-CRUZADO", () => caixaCruzado(api, ctx));
  await run("CRIT-RBAC-CAIXA-PROPRIO", () => caixaProprio(api, ctx));
  await run("CRIT-RBAC-MEMBROS-CRUZADO", () => membrosCruzado(api, ctx));
  await run("CRIT-ESCALA-EVENTO-PROPRIA", () => escalaPropria(api, ctx));
  await run("CRIT-ESCALA-EVENTO-CRUZADA", () => escalaCruzada(api, ctx));
  await run("CRIT-LITURGIA-PLANILHA", () => planilha(productRoot));
  await run("CRIT-LITURGIA-RIACHO", () => liturgia(api, ctx));
  await run("CRIT-NIVER-AVISO", () => aviso(api, productRoot, databaseUrl, ctx));
  await run("CRIT-NIVER-DOIS-DIA", () => doisNoDia(ctx));
  await run("CRIT-NIVER-FORJAVEL", () => destinatarioForjavel(api, productRoot, ctx));
  await run("CRIT-MAPA-REGIAO", () => mapaRegiao(api, ctx));
  await run("CRIT-MAPA-GEOCODIGO-REAL", () => geocodigo(api, ctx, productRoot));
  await run("CRIT-MAPA-REGEX", () => regexFixture(productRoot, ctx));
  await run("CRIT-TRILHAS-SECRETARIA", () => trilhaSecretaria(api, ctx));
  await run("CRIT-TRILHAS-MUTACAO", () => trilhaMutacao(api, ctx));
  await run("CRIT-GRUPOS-SECRETARIA", () => gruposSecretaria(api, ctx));
  await run("CRIT-TRILHAS-BUSCA", () => trilhaBusca(api, ctx));
  await run("CRIT-TRILHAS-AUTOINSCRICAO", () => autoinscricao(api, ctx));
  await run("CRIT-GRUPOS-PUBLICO", () => gruposPublicos(api, ctx));
  await run("CRIT-GRUPOS-FLUXO", () => gruposFluxo(api, ctx));

  if (webUrl) {
    await run("CRIT-RBAC-URL-OUTRO", () => telaOutroMinisterio(webUrl, ctx, outDir));
    await run("CRIT-ESCALA-EVENTO-UI", () => telaEscala(api, webUrl, ctx, outDir));
    await run("CRIT-ACORDEAO", () => acordeao(webUrl, ctx, outDir));
    await run("CRIT-COMPROVANTES", () => comprovantes(api, webUrl, ctx, outDir));
    await run("CRIT-NIVER-LISTA", () => telaAniversario(webUrl, ctx, outDir));
    await run("CRIT-NIVER-WHATSAPP", () => telaWhatsapp(webUrl, ctx, outDir));
    await run("CRIT-MAPA-TELA", () => telaMapa(webUrl, ctx, outDir));
  } else {
    for (const id of ["CRIT-RBAC-URL-OUTRO", "CRIT-ESCALA-EVENTO-UI", "CRIT-ACORDEAO", "CRIT-COMPROVANTES", "CRIT-NIVER-LISTA", "CRIT-NIVER-WHATSAPP", "CRIT-MAPA-TELA"]) {
      results[id] = blockedLocal(id, "Next local não informado.", "WEB_LOCAL_AUSENTE");
      lines.push(`${id} BLOCKED`);
    }
  }
  return { results, log: lines.join("\n"), eventId: ctx.eventId, ministries: ctx.ministries };
}

async function prepare(api, productRoot, databaseUrl, sessions) {
  const data = await withPrisma(productRoot, databaseUrl, async prisma => {
    const church = await prisma.church.findFirst({ where: { slug: "riacho-fundo-1" } });
    const ministries = await prisma.ministry.findMany({
      where: { churchId: church.id, slug: { in: ["atmosfera", "louvor-demo"] } },
      select: { id: true, slug: true, name: true },
    });
    const asset = await prisma.ledgerAccount.findFirst({ where: { churchId: church.id, type: "ASSET", active: true }, orderBy: { code: "asc" } });
    const revenue = await prisma.ledgerAccount.findFirst({ where: { churchId: church.id, type: "REVENUE", active: true }, orderBy: { code: "asc" } });
    const expense = await prisma.ledgerAccount.findFirst({ where: { churchId: church.id, type: "EXPENSE", active: true }, orderBy: { code: "asc" } });
    const author = await prisma.user.findUnique({ where: { email: "platform.demo@example.test" }, select: { id: true } });
    const members = await prisma.churchMembership.findMany({
      where: { churchId: church.id, status: { in: ["ACTIVE", "PENDING_ADMISSION"] } },
      select: { status: true, personId: true },
      orderBy: { personId: "asc" },
    });
    const people = members.map(item => ({ id: item.personId, status: item.status }));
    const seeded = [];
    for (const ministry of ministries) {
      const amount = ministry.slug === "louvor-demo" ? 8100 : 4200;
      const description = ministry.slug === "louvor-demo" ? "Caixa sintético Louvor QA" : "Caixa sintético Atmosfera QA";
      const center = await prisma.costCenter.upsert({
        where: { churchId_code: { churchId: church.id, code: `MIN:${ministry.id}` } },
        update: { name: description, active: true },
        create: { organizationId: church.organizationId, churchId: church.id, code: `MIN:${ministry.id}`, name: description },
      });
      const existing = await prisma.ledgerEntry.findFirst({ where: { churchId: church.id, description } });
      if (!existing && asset && revenue && expense && author) {
        const entry = await prisma.ledgerEntry.create({
          data: {
            organizationId: church.organizationId,
            churchId: church.id,
            entryDate: new Date("2026-12-03"),
            description,
            status: "APPROVED",
            amountCents: amount,
            createdByUserId: author.id,
            firstApprovedAt: new Date(),
            costCenterId: center.id,
            competenceYear: 2026,
            competenceMonth: 12,
          },
        });
        const lines = ministry.slug === "louvor-demo"
          ? [[asset.id, "DEBIT", amount], [revenue.id, "CREDIT", amount]]
          : [[expense.id, "DEBIT", amount], [asset.id, "CREDIT", amount]];
        await prisma.ledgerEntryLine.createMany({
          data: lines.map(([accountId, side, amountCents]) => ({ entryId: entry.id, accountId, side, amountCents })),
        });
      }
      seeded.push({ slug: ministry.slug, amount, description });
    }
    const active = people.filter(person => person.status === "ACTIVE");
    const located = active.slice(0, Math.max(active.length - 1, 0));
    for (const person of located) {
      await prisma.person.update({
        where: { id: person.id },
        data: { address: `Rua Sintética ${person.id.slice(-4)}, Riacho Fundo I, Brasília DF` },
      });
    }
    const street = active.at(-1);
    const other = people.find(person => person.status !== "ACTIVE");
    if (street) await prisma.person.update({ where: { id: street.id }, data: { address: "Rua Sem Bairro Sintetica" } });
    if (other) await prisma.person.update({ where: { id: other.id }, data: { address: "Avenida Paulista, São Paulo SP" } });
    const birthday = await prisma.person.findFirst({ where: { email: "pastor.demo@example.test" }, select: { id: true } });
    const otherBirthday = await prisma.person.findFirst({ where: { email: "bruno.demo@example.test" }, select: { id: true } });
    const secretary = await prisma.person.findFirst({ where: { email: "ana.demo@example.test" }, select: { id: true } });
    const sameDay = new Date("1990-12-04T12:00:00.000Z");
    if (birthday) await prisma.person.update({ where: { id: birthday.id }, data: { birthDate: sameDay } });
    if (otherBirthday) await prisma.person.update({ where: { id: otherBirthday.id }, data: { birthDate: sameDay } });
    if (secretary) await prisma.person.update({ where: { id: secretary.id }, data: { birthDate: new Date("1991-06-15T12:00:00.000Z") } });
    return {
      church, ministries, seeded,
      birthdayId: birthday?.id ?? "",
      otherBirthdayId: otherBirthday?.id ?? "",
      secretaryPersonId: secretary?.id ?? "",
      streetId: street?.id ?? "",
      otherId: other?.id ?? "",
      located: located.length,
    };
  });
  const bySlug = Object.fromEntries(data.ministries.map(item => [item.slug, item]));
  return {
    ...data,
    bySlug,
    sessions,
    note: `caixa ${data.seeded.map(item => item.slug).join(",")}; aniversariantes ${data.birthdayId ? "pastor" : "sem-pastor"}+${data.otherBirthdayId ? "membro" : "sem-membro"}`,
    eventId: null,
  };
}

async function caixaCruzado(api, ctx) {
  const louvor = ctx.bySlug["louvor-demo"];
  const atmosfera = ctx.bySlug.atmosfera;
  const pairs = [
    ["líder de Louvor no caixa de Atmosfera", ctx.sessions.LIDER_LOUVOR, atmosfera?.id],
    ["líder de Atmosfera no caixa de Louvor", ctx.sessions.LIDER_ATMOSFERA, louvor?.id],
    ["membro no caixa de Louvor", ctx.sessions.MEMBRO, louvor?.id],
    ["pastor no caixa de Louvor", ctx.sessions.PASTOR, louvor?.id],
  ];
  const responses = [];
  for (const [label, actor, ministryId] of pairs) {
    const summary = ministryId ? await callApi(api, `/ministries/${ministryId}/financial-summary`, { token: actor.token }) : null;
    const entries = ministryId ? await callApi(api, `/ministries/${ministryId}/financial-entries`, { token: actor.token }) : null;
    responses.push({ label, summary: summary?.status, entries: entries?.status });
  }
  const again = await callApi(api, `/ministries/${atmosfera.id}/financial-summary`, { token: ctx.sessions.LIDER_LOUVOR.token });
  const checks = [
    check("os dois ministérios existem na massa", Boolean(louvor?.id && atmosfera?.id), `${louvor?.id ?? "sem"} / ${atmosfera?.id ?? "sem"}`),
    check("cada acesso indevido recebe 403 no resumo e no extrato", responses.every(item => item.summary === 403 && item.entries === 403), JSON.stringify(responses)),
    check("a segunda leitura do líder cruzado continua 403", again.status === 403, `HTTP ${again.status}`),
  ];
  return done("CRIT-RBAC-CAIXA-CRUZADO", checks, "Isolamento de caixa conferido entre Louvor e Atmosfera, membro e pastor.", "Repetir os dois ministryId no SHA seguinte.");
}

async function caixaProprio(api, ctx) {
  const reads = [];
  for (const slug of ["louvor-demo", "atmosfera"]) {
    const ministry = ctx.bySlug[slug];
    const actor = slug === "louvor-demo" ? ctx.sessions.LIDER_LOUVOR : ctx.sessions.LIDER_ATMOSFERA;
    const first = await callApi(api, `/ministries/${ministry.id}/financial-summary`, { token: actor.token });
    const second = await callApi(api, `/ministries/${ministry.id}/financial-entries`, { token: actor.token });
    reads.push({ slug, first, second });
  }
  const louvor = reads[0];
  const atmosfera = reads[1];
  const louvorText = JSON.stringify(louvor.second.json ?? {});
  const atmosferaText = JSON.stringify(atmosfera.second.json ?? {});
  const checks = [
    check("Louvor lê o próprio saldo de 8100", louvor.first.status === 200 && louvor.first.json?.balanceCents === 8100 && louvor.first.json?.incomeCents === 8100, `HTTP ${louvor.first.status} saldo ${louvor.first.json?.balanceCents}`),
    check("Atmosfera lê a própria despesa de 4200", atmosfera.first.status === 200 && atmosfera.first.json?.expenseCents === 4200 && atmosfera.first.json?.balanceCents === -4200, `HTTP ${atmosfera.first.status} saldo ${atmosfera.first.json?.balanceCents}`),
    check("o extrato de um não traz a descrição do outro", !louvorText.includes("Atmosfera QA") && !atmosferaText.includes("Louvor QA") && louvor.second.json?.entries?.length >= 1, `louvor ${louvor.second.status}; atmosfera ${atmosfera.second.status}`),
  ];
  return done("CRIT-RBAC-CAIXA-PROPRIO", checks, "Cada líder releu só o lançamento sintético do próprio centro MIN:{id}.", "Conferir de novo os dois saldos distintos.");
}

async function membrosCruzado(api, ctx) {
  const louvor = ctx.bySlug["louvor-demo"].id;
  const atmosfera = ctx.bySlug.atmosfera.id;
  const denied = await callApi(api, `/ministry-scope/${louvor}/formal-memberships`, { token: ctx.sessions.LIDER_ATMOSFERA.token });
  const own = await callApi(api, `/ministry-scope/${louvor}/formal-memberships`, { token: ctx.sessions.LIDER_LOUVOR.token });
  const again = await callApi(api, `/ministry-scope/${atmosfera}/formal-memberships`, { token: ctx.sessions.LIDER_LOUVOR.token });
  const guest = ctx.sessions.CONVIDADO?.token
    ? await callApi(api, `/ministry-scope/${louvor}/formal-memberships`, { token: ctx.sessions.CONVIDADO.token })
    : { status: 0 };
  const checks = [
    check("Atmosfera não lista a equipe de Louvor", denied.status === 403, `HTTP ${denied.status} ${messageOf(denied)}`),
    check("Louvor não lista a equipe de Atmosfera na releitura", again.status === 403, `HTTP ${again.status}`),
    check("Louvor lista a própria equipe", own.status === 200 && Array.isArray(own.json?.members), `HTTP ${own.status}; integrantes ${own.json?.members?.length ?? 0}`),
    check("convidado não lista equipe ministerial", guest.status === 403 || guest.status === 401, `HTTP ${guest.status}`),
  ];
  return done("CRIT-RBAC-MEMBROS-CRUZADO", checks, "A equipe formal ficou restrita ao ministério do grant.", "Repetir o par de ministryId.");
}

async function escalaPropria(api, ctx) {
  const stamp = randomBytes(3).toString("hex");
  const created = await callApi(api, "/events", {
    method: "POST",
    token: ctx.sessions.SECRETARIA.token,
    json: { name: "Evento sintético escala", slug: `escala-sint-${stamp}`, startsAt: "2027-03-14T18:00:00.000Z", locationText: "Templo" },
  });
  ctx.eventId = created.json?.id ?? null;
  const ministryId = ctx.bySlug["louvor-demo"].id;
  const roster = ctx.eventId
    ? await callApi(api, `/rosters/by-event/${ctx.eventId}?ministryId=${ministryId}`, { method: "POST", token: ctx.sessions.LIDER_LOUVOR.token })
    : null;
  const listed = ctx.eventId
    ? await callApi(api, `/rosters/by-event/${ctx.eventId}?ministryId=${ministryId}`, { token: ctx.sessions.LIDER_LOUVOR.token })
    : null;
  const own = (listed?.json?.rosters ?? []).find(item => item.ministryId === ministryId) ?? roster?.json;
  const checks = [
    check("a secretaria cria o evento sintético", Boolean(ctx.eventId), `HTTP ${created.status} ${messageOf(created)}`),
    check("o líder de Louvor gera a escala daquele evento", Boolean(roster && roster.status < 300 && (roster.json?.id || roster.json?.ministryId)), roster ? `HTTP ${roster.status} ${messageOf(roster)}` : "sem evento"),
    check("a releitura continua no ministério de Louvor", own?.ministryId === ministryId || (listed?.json?.rosters ?? []).some(item => item.ministryId === ministryId), `HTTP ${listed?.status}`),
  ];
  return done("CRIT-ESCALA-EVENTO-PROPRIA", checks, "A escala do evento ficou vinculada a Louvor e ao evento, e sobreviveu à releitura.", "Repetir by-event com outro slug.");
}

async function escalaCruzada(api, ctx) {
  const eventId = ctx.eventId;
  const louvor = ctx.bySlug["louvor-demo"].id;
  const crossed = eventId
    ? await callApi(api, `/rosters/by-event/${eventId}?ministryId=${louvor}`, { token: ctx.sessions.LIDER_ATMOSFERA.token })
    : null;
  const ownList = eventId
    ? await callApi(api, `/rosters/by-event/${eventId}`, { token: ctx.sessions.LIDER_ATMOSFERA.token })
    : null;
  const registrations = eventId
    ? await callApi(api, `/events/${eventId}/registrations`, { token: ctx.sessions.LIDER_LOUVOR.token })
    : null;
  const events = await callApi(api, "/events", { token: ctx.sessions.LIDER_LOUVOR.token });
  const member = eventId
    ? await callApi(api, `/rosters/by-event/${eventId}?ministryId=${louvor}`, { method: "POST", token: ctx.sessions.MEMBRO.token })
    : null;
  const leaked = (ownList?.json?.rosters ?? []).some(item => item.ministryId === louvor);
  const checks = [
    check("Atmosfera não abre a escala de Louvor pela URL da API", crossed?.status === 403, `HTTP ${crossed?.status} ${messageOf(crossed ?? {})}`),
    check("a lista sem ministryId não entrega a escala de Louvor", ownList?.status === 403 || !leaked, `HTTP ${ownList?.status}; vazou=${leaked}`),
    check("Louvor não lê inscrições nem a gestão de eventos", registrations?.status === 403 && events.status === 403, `inscrições ${registrations?.status}; eventos ${events.status}`),
    check("membro não gera a escala do evento", member?.status === 403, `HTTP ${member?.status}`),
  ];
  return done("CRIT-ESCALA-EVENTO-CRUZADA", checks, "A escala ministerial do evento recusou o outro líder, o membro e a gestão de inscrições.", "Repetir a URL by-event e /events/:id/registrations.");
}

function planilha(productRoot) {
  const files = walk(productRoot, 0);
  const verdict = spreadsheetVerdict(files);
  if (!verdict.absent) {
    return done("CRIT-LITURGIA-PLANILHA", [
      check("a planilha original foi localizada", true, verdict.found.join(", ")),
      check("o confronto campo a campo ainda depende da leitura", false, "Arquivo achado; o confronto não foi inventado."),
    ], `Arquivos: ${verdict.found.join(", ")}`, "Confrontar com o responsável antes de aprovar.");
  }
  return blockedLocal(
    "CRIT-LITURGIA-PLANILHA",
    "Planilha original ausente. worshipOrder.ts do Kairos e a planilha combinada com o responsável não estão neste checkout. Nenhum campo foi inventado para preencher a lacuna.",
    "PLANILHA_ORIGINAL_AUSENTE",
  );
}

async function liturgia(api, ctx) {
  const preview = await callApi(api, "/service-orders/planning/preview?year=2027&month=3", { token: ctx.sessions.PASTOR.token });
  const generated = await callApi(api, "/service-orders/planning/generate", {
    method: "POST",
    token: ctx.sessions.PASTOR.token,
    json: { year: 2027, month: 3 },
  });
  const listed = await callApi(api, "/service-orders", { token: ctx.sessions.PASTOR.token });
  const text = `${JSON.stringify(preview.json ?? {})} ${JSON.stringify(generated.json ?? {})} ${JSON.stringify(listed.json ?? {})}`;
  const present = MOMENTS.filter(title => text.includes(title));
  const denied = await callApi(api, "/service-orders/planning/preview?year=2027&month=3", { token: ctx.sessions.MEMBRO.token });
  const checks = [
    check("os nove momentos de Riacho aparecem na prévia ou na geração", present.length === MOMENTS.length, `${present.length}/9; HTTP prévia ${preview.status}; geração ${generated.status} ${messageOf(generated)}`),
    check("a listagem pastoral relê a ordem depois da geração", listed.status === 200 && (present.length === MOMENTS.length || JSON.stringify(listed.json ?? {}).includes("Vídeo Prelúdio")), `HTTP ${listed.status}`),
    check("membro não lê o planejamento", denied.status === 403, `HTTP ${denied.status}`),
  ];
  return done("CRIT-LITURGIA-RIACHO", checks, "A liturgia julgada é a de buildServiceMoments neste repositório, não a planilha ausente.", "Não promover estes nove momentos ao lugar da planilha original.");
}

async function aviso(api, productRoot, databaseUrl, ctx) {
  const hour = await publishBirthdayHour(api, ctx.sessions.PLATFORM_ADMIN.token);
  const audience = await callApi(api, "/reports/birthday-audiences", { token: ctx.sessions.SECRETARIA.token });
  const run = await callApi(api, "/reports/birthday-notices/run", { method: "POST", token: ctx.sessions.SECRETARIA.token });
  const denied = await callApi(api, "/reports/birthday-notices/run", { method: "POST", token: ctx.sessions.MEMBRO.token });
  const storedBirth = ctx.birthdayId
    ? await withPrisma(productRoot, databaseUrl, prisma => prisma.person.findUnique({
      where: { id: ctx.birthdayId },
      select: { birthDate: true },
    }))
    : null;
  const birthIso = storedBirth?.birthDate ? new Date(storedBirth.birthDate).toISOString() : "ausente";
  const stored = await withPrisma(productRoot, databaseUrl, prisma => prisma.birthdayNotice.findMany({
    where: { occasionDate: new Date("2026-12-04T00:00:00.000Z") },
    select: { recipientPersonId: true },
  }));
  const names = await withPrisma(productRoot, databaseUrl, async prisma => {
    const ids = stored.map(row => row.recipientPersonId);
    const people = ids.length ? await prisma.person.findMany({ where: { id: { in: ids } }, select: { id: true, displayName: true } }) : [];
    const roles = await prisma.user.findMany({
      where: { personId: { in: ids }, grants: { some: { role: { code: { in: ["PASTOR", "SECRETARIA", "LIDER_MINISTERIO"] } } } } },
      select: { personId: true, grants: { select: { role: { select: { code: true } } } } },
    });
    return { people: people.length, roles: roles.map(row => row.grants.map(grant => grant.role.code)).flat() };
  });
  const again = await callApi(api, "/reports/birthday-notices/run", { method: "POST", token: ctx.sessions.SECRETARIA.token });
  const reread = await withPrisma(productRoot, databaseUrl, prisma => prisma.birthdayNotice.findMany({
    where: { occasionDate: new Date("2026-12-04T00:00:00.000Z") },
    select: { recipientPersonId: true, subjects: { select: { subjectPersonId: true } } },
  }));
  const ids = reread.map(row => row.recipientPersonId);
  const pastorSubjects = reread.find(row => row.recipientPersonId === ctx.birthdayId)?.subjects.map(item => item.subjectPersonId) ?? [];
  const secretarySubjects = reread.find(row => row.recipientPersonId === ctx.secretaryPersonId)?.subjects.map(item => item.subjectPersonId) ?? [];
  const ownSubject = reread.some(row => row.subjects.some(item => item.subjectPersonId === row.recipientPersonId));
  const day = twoBirthdayVerdict({
    pastorId: ctx.birthdayId,
    otherId: ctx.otherBirthdayId,
    secretaryId: ctx.secretaryPersonId,
    recipientIds: ids,
    pastorSubjects,
  });
  ctx.birthdayDay = {
    day, ids, pastorSubjects, secretarySubjects, ownSubject,
    created: run.json?.created ?? null, again: again.json?.created ?? null, audience: audience.status,
  };
  const saidasDir = new URL("../reports/saidas-backend/", import.meta.url);
  fs.mkdirSync(saidasDir, { recursive: true });
  fs.writeFileSync(new URL("aniversario.json", saidasDir), JSON.stringify({
    birthIso,
    audienceStatus: audience.status,
    audienceDate: audience.json?.date ?? null,
    run: run.json ?? messageOf(run),
    again: again.json ?? messageOf(again),
    denied: denied.status,
    stored: stored.length,
    reread: reread.length,
  }, null, 2));
  const checks = [
    check("a coluna birth_date ficou no dia civil 04 de dezembro", birthIso.startsWith("1990-12-04"), `birth_date ${birthIso}`),
    check("a audiência de hoje inclui o pastor e o outro aniversariante", audience.status === 200 && JSON.stringify(audience.json ?? {}).includes(ctx.birthdayId) && JSON.stringify(audience.json ?? {}).includes(ctx.otherBirthdayId), `HTTP ${audience.status}; data ${audience.json?.date ?? "ausente"}; pastor ${ctx.birthdayId || "ausente"}; outro ${ctx.otherBirthdayId || "ausente"}`),
    check("secretaria que não aniversaria recebe o aviso dos dois", run.status < 300 && day.secretaryReceives && secretarySubjects.includes(ctx.birthdayId) && secretarySubjects.includes(ctx.otherBirthdayId), `HTTP ${run.status} ${messageOf(run)}; avisos ${stored.length}; assuntos da secretaria ${secretarySubjects.length}; papéis ${[...new Set(names.roles)].join(",")}; hora ${hour}`),
    check("o membro aniversariante não entra na lista de avisos de ofício", day.otherCelebrantNotInOfficeList, `membro ${ctx.otherBirthdayId || "ausente"}`),
    check("membro não dispara o aviso", denied.status === 403, `HTTP ${denied.status}`),
    check("a segunda execução não duplica", again.status < 300 && reread.length === stored.length && (again.json?.created === 0 || again.json?.created == null), `segunda HTTP ${again.status}; criados ${again.json?.created}; linhas ${reread.length}`),
  ];
  return done("CRIT-NIVER-AVISO", checks, "O aviso ficou em birthday_notice. Nenhum provedor externo foi chamado.", "Repetir os dois aniversariantes no mesmo dia.");
}

function doisNoDia(ctx) {
  const day = ctx.birthdayDay?.day;
  const checks = [
    check("o pastor aniversariante recebe o aviso sobre a outra pessoa e não sobre si", Boolean(day?.pastorReceivesOthers), day ? `destinatários ${ctx.birthdayDay.ids.length}; assuntos do pastor ${ctx.birthdayDay.pastorSubjects.join(",") || "nenhum"}` : "aviso ainda não gravado"),
    check("nenhum aviso lista o destinatário como assunto de si", ctx.birthdayDay?.ownSubject === false, `autoassunto=${ctx.birthdayDay?.ownSubject}`),
    check("a secretaria continua recebendo", Boolean(day?.secretaryReceives), `secretaria=${day?.secretaryReceives}; assuntos ${(ctx.birthdayDay?.secretarySubjects ?? []).length}`),
    check("o outro aniversariante não recebe o aviso de ofício sobre si", Boolean(day?.otherCelebrantNotInOfficeList), `excluído=${day?.otherCelebrantNotInOfficeList}`),
  ];
  return done(
    "CRIT-NIVER-DOIS-DIA",
    checks,
    "O pastor aniversariante ficou como destinatário só da outra pessoa. birthday_notice_subjects foi relido no Postgres.",
    "Repetir os dois aniversariantes e a tabela birthday_notice_subjects.",
  );
}

async function destinatarioForjavel(api, productRoot, ctx) {
  const fixtures = ["qa_birthday_ana", "qa_birthday_lucas", "qa_birthday_rita"];
  const forged = await callApi(api, "/reports/birthday-whatsapp", {
    method: "POST",
    token: ctx.sessions.SECRETARIA.token,
    json: {
      personId: "qa_birthday_fora_da_fixture",
      message: "Mensagem de auditoria local, sem saída.",
      recipientName: "Pessoa Nao Cadastrada",
    },
  });
  const known = await callApi(api, "/reports/birthday-whatsapp", {
    method: "POST",
    token: ctx.sessions.SECRETARIA.token,
    json: {
      personId: "qa_birthday_ana",
      message: "Mensagem de exemplo da fixture.",
      recipientName: "Ana Exemplo (fixture sintética)",
    },
  });
  const member = await callApi(api, "/reports/birthday-whatsapp", {
    method: "POST",
    token: ctx.sessions.MEMBRO.token,
    json: { personId: "qa_birthday_ana", message: "Mensagem de exemplo da fixture.", recipientName: "Ana Exemplo (fixture sintética)" },
  });
  const pointed = await callApi(api, "/reports/birthday-whatsapp", {
    method: "POST",
    token: ctx.sessions.SECRETARIA.token,
    json: {
      personId: "qa_birthday_ana",
      message: "https://wa.me/5500000000000",
      recipientName: "Ana Exemplo (fixture sintética)",
    },
  });
  if ([forged, known, member, pointed].every(response => response.status === 404)) {
    return foraDeEscopo(
      "CRIT-NIVER-FORJAVEL",
      "A rota /reports/birthday-whatsapp respondeu 404 nas quatro tentativas, inclusive no identificador fora da fixture. Nenhuma mensagem saiu da máquina. WhatsApp está fora de escopo pela decisão de 03/12; o canal julgado é a central do aplicativo.",
      "DECISAO_03_12_ROTA_AUSENTE",
      [
        check("a rota de WhatsApp não existe e não aceita destinatário", true, "HTTP 404 nas quatro chamadas"),
        check("nenhum pedido externo foi montado", true, "sem corpo de entrega"),
      ],
    );
  }
  const verdict = syntheticRecipientVerdict({
    personId: "qa_birthday_fora_da_fixture",
    accepted: forged.status < 300,
    fixtureIds: fixtures,
  });
  const knownIntegration = whatsappIntegrationVerdict(known.json ?? {});
  const adapter = await import(pathToFileURL(path.join(productRoot, "apps/api/src/piloto/whatsapp-adapter.ts")).href);
  const runtimeOff = adapter.readFixtureRuntime({ NODE_ENV: "production" });
  const explicitOff = adapter.readFixtureRuntime({ WHATSAPP_FIXTURE_RUNTIME: "off", NODE_ENV: "development" });
  const runtimeDev = adapter.readFixtureRuntime({ NODE_ENV: "development" });
  const runtimeQa = adapter.readFixtureRuntime({ WHATSAPP_FIXTURE_RUNTIME: "qa", NODE_ENV: "production" });
  const service = fs.readFileSync(path.join(productRoot, "apps/api/src/piloto/birthday-notices.service.ts"), "utf8");
  const checks = [
    check("id prefixado que não está na fixture fechada é recusado", !verdict.forgeable && forged.status >= 400 && adapter.findBirthdayFixture("qa_birthday_fora_da_fixture") == null, `HTTP ${forged.status}; nome ${forged.json?.recipient?.name ?? messageOf(forged)}; entrega ${forged.json?.externalDelivery}`),
    check("a fixture conhecida, neste DEV, fica no sandbox e não sai da máquina", known.status < 300 && knownIntegration.sandboxOnly && known.json?.externalDelivery === false && Boolean(adapter.findBirthdayFixture("qa_birthday_ana")), `HTTP ${known.status}; adaptador ${known.json?.adapter}; entrega ${known.json?.externalDelivery}`),
    check("fora de DEV e QA o runtime da fixture fica desligado", runtimeOff === "off" && explicitOff === "off" && runtimeDev === "dev" && runtimeQa === "qa" && service.includes('readFixtureRuntime(env) === "off"') && service.includes("Fixture disponível apenas em DEV ou QA."), `produção ${runtimeOff}; explícito ${explicitOff}; dev ${runtimeDev}; qa ${runtimeQa}`),
    check("mensagem que aponta para wa.me é recusada", pointed.status >= 400, `HTTP ${pointed.status} ${messageOf(pointed)}`),
    check("membro não registra o sandbox", member.status === 403, `HTTP ${member.status}`),
  ];
  return done("CRIT-NIVER-FORJAVEL", checks, "O prefixo solto foi recusado. A fixture catalogada só abre com runtime dev ou qa, e o sandbox não entrega fora da máquina.", "Repetir o personId fora do catálogo e o runtime off.");
}

async function publishBirthdayHour(api, token) {
  const draft = await callApi(api, "/system-settings/drafts", {
    method: "POST",
    token,
    json: { key: "notices.birthday.hour_brasilia", scopeKind: "CHURCH", value: "00:00", note: "Auditoria local descartável" },
  });
  if (!draft.json?.id) return `rascunho HTTP ${draft.status} ${messageOf(draft)}`;
  const review = await callApi(api, `/system-settings/revisions/${draft.json.id}/review`, { method: "POST", token, json: {} });
  const publish = await callApi(api, `/system-settings/revisions/${draft.json.id}/publish`, {
    method: "POST",
    token,
    json: { effectiveFrom: "2026-12-01T00:00:00.000Z" },
  });
  return `publicação HTTP ${publish.status} revisão ${review.status}`;
}

async function geocodigo(api, ctx, productRoot) {
  if (!ctx.mapFull) {
    const map = await callApi(api, "/reports/membership-map", { token: ctx.sessions.SECRETARIA.token });
    ctx.map = map.json?.ACTIVE ?? {};
    ctx.mapFull = map.json ?? {};
  }
  const geocoding = ctx.mapFull.geocoding ?? {};
  const mapModule = await import(pathToFileURL(path.join(productRoot, "packages/shared/src/membership-map.ts")).href);
  const official = new Set((mapModule.DF_MEMBERSHIP_REGIONS ?? []).map(row => `${row[2]},${row[3]}`));
  const unofficial = (ctx.map?.regions ?? []).filter(region => !official.has(`${region.latitude},${region.longitude}`));
  const blob = JSON.stringify(ctx.mapFull);
  const invented = unofficial.length > 0
    || (geocoding.syntheticPoints?.length ?? 0) > 0
    || Number(geocoding.realGeocoded ?? 0) > 0
    || /synthetic-address|"latitude":\s*-15\.89398/.test(blob);
  const absence = externalAbsenceVerdict({ invented });
  const checks = [
    check("realGeocoded permanece zero e o provedor está ausente", Number(geocoding.realGeocoded) === 0 && geocoding.provider === "absent", `realGeocoded ${geocoding.realGeocoded}; provedor ${geocoding.provider}; motivo ${geocoding.realBlockReason ?? ""}`),
    check("a resposta não traz coordenada inventada nem ponto de casa", !invented, `regiões fora da tabela ${unofficial.length}; artificiais ${geocoding.syntheticPoints?.length ?? 0}`),
  ];
  if (absence.status === "FAIL" || checks.some(item => !item.ok)) {
    return done("CRIT-MAPA-GEOCODIGO-REAL", checks.map(item => item.ok ? item : { ...item, ok: false }), "O mapa inventou coordenada ou afirmou geocódigo real sem provedor.", "Não calcular offset de hash e não chamar provedor externo sem autorização.");
  }
  return blockedObserved(
    "CRIT-MAPA-GEOCODIGO-REAL",
    `Geocódigo real não implementado. realGeocoded=${geocoding.realGeocoded}; provedor ${geocoding.provider}; runtime ${geocoding.runtime ?? "ausente"}. ${geocoding.realBlockReason ?? "Nenhum endereço saiu do processo."} Os centros de região administrativa não contam como geocódigo.`,
    "GEOCODIGO_REAL_NAO_IMPLEMENTADO",
    checks,
  );
}

async function regexFixture(productRoot) {
  const file = path.join(productRoot, "packages/shared/src/address-geocoder.ts");
  const source = fs.readFileSync(file, "utf8");
  const geocoder = await import(pathToFileURL(file).href);
  const samples = [
    "Rua Exemplo, Riacho Fundo I, Brasília DF",
    "Condomínio Exemplo das Acácias, Riacho Fundo I, Brasília DF",
    "QA - Centro, Riacho Fundo I, Brasília DF",
    "Quadra 1 Conjunto A, Riacho Fundo I, Brasília DF",
  ];
  const registry = geocoder.summarizeAddressGeocoding(
    samples.map(address => ({ address, provenance: "registry" })),
    geocoder.readGeocoderAdapter({ GEOCODER_ADAPTER: "external" }),
    geocoder.readGeocoderRuntime({ GEOCODER_RUNTIME: "dev" }),
  );
  const fixture = geocoder.summarizeAddressGeocoding(
    [{ address: samples[0], provenance: "fixture" }],
    "local-synthetic",
    "dev",
  );
  const fixtureOff = geocoder.summarizeAddressGeocoding(
    [{ address: samples[0], provenance: "fixture" }],
    "local-synthetic",
    geocoder.readGeocoderRuntime({}),
  );
  const blob = JSON.stringify({ registry, fixture, fixtureOff });
  const textual = /geocodeSyntheticAddress|isSyntheticAddress|exemplo\s*\|/i.test(source);
  const checks = [
    check("o módulo não classifica por regex textual nem devolve coordenada", !textual && !/"latitude"|"longitude"/.test(blob), textual ? "ainda há classificação pelo texto" : "relatório sem latitude"),
    check("cadastro com a palavra Exemplo fica retido, mesmo em dev", registry.registryHeld === samples.length && registry.fixtureRecognized === 0 && registry.realGeocoded === 0 && registry.provider === "absent", JSON.stringify(registry)),
    check("fixture explícita só conta em dev ou qa", fixture.fixtureRecognized === 1 && fixture.realGeocoded === 0 && fixtureOff.fixtureRecognized === 0 && fixtureOff.registryHeld === 1, `dev ${JSON.stringify(fixture)}; off ${JSON.stringify(fixtureOff)}`),
    check("pedido de adaptador externo não sai do processo", geocoder.readGeocoderAdapter({ GEOCODER_ADAPTER: "external" }) === "local-synthetic" && geocoder.readGeocoderRuntime({}) === "off", `runtime ${geocoder.readGeocoderRuntime({})}`),
  ];
  return done("CRIT-MAPA-REGEX", checks, "A fixture entrou só com provenance explícita. Nenhum endereço virou coordenada.", "Não reintroduzir regex de exemplo|qa nem offset de hash.");
}

async function mapaRegiao(api, ctx) {
  const map = await callApi(api, "/reports/membership-map", { token: ctx.sessions.SECRETARIA.token });
  const again = await callApi(api, "/reports/membership-map", { token: ctx.sessions.SECRETARIA.token });
  const denied = await callApi(api, "/reports/membership-map", { token: ctx.sessions.MEMBRO.token });
  const guest = ctx.sessions.CONVIDADO?.token
    ? await callApi(api, "/reports/membership-map", { token: ctx.sessions.CONVIDADO.token })
    : { status: 401 };
  const active = map.json?.ACTIVE ?? {};
  const region = (active.regions ?? []).find(item => item.id === REGION_17.id);
  ctx.map = active;
  ctx.mapFull = map.json ?? {};
  const blob = JSON.stringify(map.json ?? {});
  const covered = (active.grouped ?? 0) + (region?.count ?? 0);
  const same = JSON.stringify(again.json?.ACTIVE ?? {}) === JSON.stringify(active);
  const checks = [
    check("endereços de Riacho Fundo I entram na cobertura sem virar casa", covered >= 1 && (region == null || (region.latitude === REGION_17.latitude && region.longitude === REGION_17.longitude)), `agrupados ${active.grouped ?? 0}; região ${region?.count ?? 0}; abaixo de 5 a RA não ganha ponto`),
    check("rua sem bairro e outro estado ficam sem ponto e o texto do endereço não sai", (active.unlocated ?? 0) >= 1 && !blob.includes("Paulista") && !blob.includes("Sem Bairro"), `não localizados ${active.unlocated ?? 0}`),
    check("membro e convidado não recebem o mapa", denied.status === 403 && (guest.status === 403 || guest.status === 401), `membro ${denied.status}; convidado ${guest.status}`),
    check("a segunda leitura repete a mesma cobertura", same, `HTTP ${again.status}`),
  ];
  return done("CRIT-MAPA-REGIAO", checks, "O mapa agrega a região administrativa e deixa de fora endereço ambíguo. Isso não é geocódigo do domicílio.", "Não tratar o centro da RA como coordenada residencial.");
}

async function trilhaSecretaria(api, ctx) {
  const tracks = await callApi(api, "/discipleship/tracks", { token: ctx.sessions.SECRETARIA.token });
  const people = await callApi(api, "/discipleship/people?q=Ana", { token: ctx.sessions.SECRETARIA.token });
  const denied = [];
  for (const [persona, session] of [
    ["membro", ctx.sessions.MEMBRO],
    ["tesouraria", ctx.sessions.TESOURARIA],
    ["editor", ctx.sessions.EDITOR_SITE],
    ["publicador", ctx.sessions.PUBLICADOR_SITE],
    ["líder de Louvor", ctx.sessions.LIDER_LOUVOR],
    ["líder de Atmosfera", ctx.sessions.LIDER_ATMOSFERA],
    ["convidado", ctx.sessions.CONVIDADO],
  ]) {
    if (!session?.token) {
      denied.push(`${persona} sem sessão`);
      continue;
    }
    const response = await callApi(api, "/discipleship/tracks", { token: session.token });
    denied.push(`${persona} ${response.status}`);
  }
  const negativeOk = denied.every(item => item.endsWith(" 403") || item.endsWith(" 401"));
  const checks = [
    check("a secretaria consulta as trilhas da própria congregação", tracks.status === 200, `HTTP ${tracks.status} ${messageOf(tracks)}`),
    check("a secretaria busca pessoas da trilha", people.status === 200, `HTTP ${people.status} ${messageOf(people)}`),
    check("membro, tesouraria, editor, publicador, convidado e liderança de outro ministério continuam sem acesso", negativeOk, denied.join("; ")),
  ];
  return done("CRIT-TRILHAS-SECRETARIA", checks, "A secretaria consultou a API de trilhas. A mutação está no caso separado.", "Se a consulta continuar 403, a experiência pedida para a secretaria não está neste SHA.");
}

async function trilhaMutacao(api, ctx) {
  const pastor = ctx.sessions.PASTOR.token;
  const created = await callApi(api, "/discipleship/tracks", {
    method: "POST",
    token: pastor,
    json: { name: "Trilha estrutural auditoria QA", description: "Base para o escopo da secretaria" },
  });
  const trackId = created.json?.id;
  const stage = trackId
    ? await callApi(api, `/discipleship/tracks/${trackId}/stages`, {
      method: "POST",
      token: pastor,
      json: { title: "Etapa base auditoria", description: "Etapa criada pelo pastor", sortOrder: 1 },
    })
    : { status: 0, json: null };
  const stageId = stage.json?.id;
  const token = ctx.sessions.SECRETARIA.token;
  const postTrack = await callApi(api, "/discipleship/tracks", {
    method: "POST",
    token,
    json: { name: "Trilha estrutural secretaria QA", description: "Auditoria de escopo" },
  });
  const postStage = trackId
    ? await callApi(api, `/discipleship/tracks/${trackId}/stages`, {
      method: "POST",
      token,
      json: { title: "Etapa estrutural secretaria", description: "não deveria abrir", sortOrder: 9 },
    })
    : { status: 0, json: null };
  const patchStage = trackId && stageId
    ? await callApi(api, `/discipleship/tracks/${trackId}/stages/${stageId}`, {
      method: "PATCH",
      token,
      json: { title: "Etapa alterada secretaria", description: "alteração estrutural" },
    })
    : { status: 0, json: null };
  const postMentor = trackId && ctx.birthdayId
    ? await callApi(api, `/discipleship/tracks/${trackId}/mentors`, {
      method: "POST",
      token,
      json: { personId: ctx.birthdayId },
    })
    : { status: 0, json: null };
  const progress = await callApi(api, "/discipleship/enrollments/matricula-inexistente/progress", {
    method: "POST",
    token,
    json: { stageId: stageId || "etapa-inexistente", kind: "STARTED", note: "secretaria nao registra" },
  });
  const found = await callApi(api, "/discipleship/people?q=Ana", { token });
  const people = found.json?.people ?? [];
  const person = people.find(item => item.id && item.id !== ctx.birthdayId) ?? people[0];
  const mentorId = ctx.birthdayId && ctx.birthdayId !== person?.id ? ctx.birthdayId : "";
  const enrolled = trackId && person?.id
    ? await callApi(api, "/discipleship/enrollments", {
      method: "POST",
      token,
      json: { trackId, personId: person.id },
    })
    : { status: 0, json: null };
  let enrollmentId = enrolled.json?.id;
  if (!enrollmentId && enrolled.status === 409 && trackId && person?.id) {
    const existing = await callApi(api, `/discipleship/enrollments?trackId=${trackId}&personId=${person.id}`, { token });
    enrollmentId = (existing.json?.enrollments ?? []).find(item => item.personId === person.id)?.id;
  }
  const patched = enrollmentId
    ? await callApi(api, `/discipleship/enrollments/${enrollmentId}`, {
      method: "PATCH",
      token,
      json: { status: "PAUSED" },
    })
    : { status: 0, json: null };
  const mentored = enrollmentId && mentorId
    ? await callApi(api, `/discipleship/enrollments/${enrollmentId}/mentor`, {
      method: "PATCH",
      token,
      json: { mentorPersonId: mentorId },
    })
    : { status: 0, json: null };
  const reread = enrollmentId
    ? await callApi(api, `/discipleship/enrollments?trackId=${trackId}`, { token })
    : { status: 0, json: null };
  const row = (reread.json?.enrollments ?? []).find(item => item.id === enrollmentId);
  const memberWrite = await callApi(api, "/discipleship/tracks", {
    method: "POST",
    token: ctx.sessions.MEMBRO.token,
    json: { name: "Trilha membro nao" },
  });
  let otherChurch = "sem troca";
  const switched = await callApi(api, "/auth/switch-church", {
    method: "POST",
    token,
    json: { churchId: "demoChurchDest02" },
  });
  if (switched.json?.accessToken) {
    const foreign = await callApi(api, "/discipleship/tracks", {
      method: "POST",
      token: switched.json.accessToken,
      json: { name: "Trilha outra congregacao" },
    });
    otherChurch = `HTTP ${foreign.status}`;
    const back = await callApi(api, "/auth/switch-church", {
      method: "POST",
      token: switched.json.accessToken,
      json: { churchId: ctx.church.id },
    });
    if (back.json?.accessToken) ctx.sessions.SECRETARIA.token = back.json.accessToken;
  } else {
    otherChurch = `troca HTTP ${switched.status} ${messageOf(switched)}`;
  }
  const verdict = trackMutationVerdict({
    postTrack: postTrack.status,
    postStage: postStage.status,
    patchStage: patchStage.status,
    postMentor: postMentor.status,
  });
  const kept = row?.status === "PAUSED" && row?.mentorPersonId === mentorId && row?.personId === person?.id;
  const checks = [
    check("secretaria não cria trilha, etapa nem mentor e não registra progresso", postTrack.status === 403 && postStage.status === 403 && patchStage.status === 403 && postMentor.status === 403 && progress.status === 403 && !verdict.overGranted, `POST trilha ${postTrack.status}; POST etapa ${postStage.status}; PATCH etapa ${patchStage.status}; POST mentor ${postMentor.status}; progresso ${progress.status}; base do pastor ${created.status}`),
    check("secretaria matricula, pausa e troca o mentor, e a releitura confirma", (enrolled.status < 300 || enrolled.status === 409) && patched.status < 300 && mentored.status < 300 && kept, `matrícula ${enrolled.status}; pausa ${patched.status}; mentor ${mentored.status}; releitura ${reread.status} status ${row?.status ?? "ausente"}`),
    check("membro não cria trilha", memberWrite.status === 403, `HTTP ${memberWrite.status}`),
    check("a mesma secretaria, na outra congregação, não cria trilha da piloto", otherChurch === "HTTP 403", otherChurch),
  ];
  return done("CRIT-TRILHAS-MUTACAO", checks, "A secretaria matriculou e atualizou a situação e o mentor. Criar trilha, etapa, mentor ou progresso ficou em 403, inclusive na outra congregação.", "Repetir a releitura da matrícula pausada e os 403 estruturais.");
}

async function gruposSecretaria(api, ctx) {
  const token = ctx.sessions.SECRETARIA.token;
  const created = await callApi(api, "/small-groups", {
    method: "POST",
    token,
    json: { name: "Grupo que a secretaria nao cadastra" },
  });
  const listed = await callApi(api, "/small-groups", { token });
  const edited = await callApi(api, "/small-groups/grupo-inexistente", {
    method: "PATCH",
    token,
    json: { name: "Grupo alterado pela secretaria" },
  });
  const checks = [
    check("secretaria não cria grupo de amizade", created.status === 403, `HTTP ${created.status} ${messageOf(created)}`),
    check("secretaria não lista a gestão de grupos", listed.status === 403, `HTTP ${listed.status}`),
    check("secretaria não altera grupo", edited.status === 403, `HTTP ${edited.status}`),
  ];
  return done("CRIT-GRUPOS-SECRETARIA", checks, "O cadastro de grupos permanece fora da secretaria.", "Não acrescentar SECRETARIA aos papéis de /small-groups.");
}

async function trilhaBusca(api, ctx) {
  const short = await callApi(api, "/discipleship/people?q=A", { token: ctx.sessions.PASTOR.token });
  const found = await callApi(api, "/discipleship/people?q=Ana", { token: ctx.sessions.PASTOR.token });
  const people = found.json?.people ?? [];
  const person = people.find(item => /ana/i.test(item.displayName ?? "")) ?? people[0];
  const tracks = await callApi(api, "/discipleship/tracks", { token: ctx.sessions.PASTOR.token });
  let trackId = (tracks.json?.tracks ?? []).find(item => item.code === "conexao" || /conex/i.test(item.name ?? ""))?.id;
  if (!trackId) {
    const created = await callApi(api, "/discipleship/tracks", {
      method: "POST",
      token: ctx.sessions.PASTOR.token,
      json: { name: "Trilha sintética QA", description: "Auditoria local" },
    });
    trackId = created.json?.id;
  }
  const stage = trackId
    ? await callApi(api, `/discipleship/tracks/${trackId}/stages`, {
      method: "POST",
      token: ctx.sessions.PASTOR.token,
      json: { title: "Acolhida sintética", description: "Etapa local", sortOrder: 1 },
    })
    : null;
  const enrolled = trackId && person?.id
    ? await callApi(api, "/discipleship/enrollments", {
      method: "POST",
      token: ctx.sessions.PASTOR.token,
      json: { trackId, personId: person.id },
    })
    : null;
  const reread = trackId
    ? await callApi(api, `/discipleship/enrollments?trackId=${trackId}`, { token: ctx.sessions.PASTOR.token })
    : null;
  const kept = (reread?.json?.enrollments ?? []).some(item => item.personId === person?.id);
  const checks = [
    check("uma letra não despeja a congregação", short.status === 200 && (short.json?.people ?? []).length === 0, `HTTP ${short.status} itens ${(short.json?.people ?? []).length}`),
    check("a busca devolve no máximo 15 pessoas", found.status === 200 && people.length > 0 && people.length <= 15, `itens ${people.length}`),
    check("a matrícula continua na releitura", Boolean(kept && enrolled && (enrolled.status < 300 || enrolled.status === 409)), `matrícula ${enrolled?.status ?? "sem"} ${messageOf(enrolled ?? {})}; etapa ${stage?.status ?? "sem"}; releitura ${kept}`),
  ];
  ctx.trackId = trackId;
  return done("CRIT-TRILHAS-BUSCA", checks, "A seleção da trilha usou busca limitada e a matrícula persistiu.", "Repetir a busca com outro nome sintético.");
}

async function autoinscricao(api, ctx) {
  const first = await callApi(api, "/discipleship/me/connection", { method: "POST", token: ctx.sessions.MEMBRO.token });
  const read = await callApi(api, "/discipleship/me/connection", { token: ctx.sessions.MEMBRO.token });
  const guest = ctx.sessions.CONVIDADO?.token
    ? await callApi(api, "/discipleship/me/connection", { method: "POST", token: ctx.sessions.CONVIDADO.token })
    : null;
  const checks = [
    check("o membro entra na Trilha da Conexão", first.status < 300 || /já|exist|ACTIVE/i.test(messageOf(first)), `HTTP ${first.status} ${messageOf(first)}`),
    check("a jornada continua na leitura seguinte", read.status === 200 && JSON.stringify(read.json ?? {}).length > 2, `HTTP ${read.status}`),
    check("o convidado também pode se inscrever ou recebe recusa explícita", !guest || guest.status < 300 || guest.status === 403, guest ? `HTTP ${guest.status}` : "sem convidado"),
  ];
  return done("CRIT-TRILHAS-AUTOINSCRICAO", checks, "A autoinscrição prevista foi chamada e relida.", "Repetir /discipleship/me/connection.");
}

async function gruposPublicos(api, ctx) {
  const stamp = randomBytes(3).toString("hex");
  const leader = await callApi(api, "/auth/me", { token: ctx.sessions.PASTOR.token });
  const leaderId = leader.json?.personId;
  const secretStreet = `Residencia sintetica ${stamp} QS 1`;
  const publicName = `Grupo sintetico ${stamp}`;
  const hidden = await callApi(api, "/small-groups", {
    method: "POST",
    token: ctx.sessions.PASTOR.token,
    json: { name: `Casa sintetica ${stamp}`, meetingAddress: secretStreet, publicListed: false, leaderPersonId: leaderId },
  });
  const visible = await callApi(api, "/small-groups", {
    method: "POST",
    token: ctx.sessions.PASTOR.token,
    json: {
      name: publicName,
      meetingAddress: "Templo, Riacho Fundo I, Brasilia DF",
      meetsAtHint: "quartas, 19h",
      publicListed: true,
      leaderPersonId: leaderId,
      contactWhatsApp: "5561000000000",
    },
  });
  const pub = await callApi(api, "/public/groups");
  const again = await callApi(api, "/public/groups");
  const blob = JSON.stringify(pub.json ?? {});
  const region = (pub.json?.groups ?? []).find(item => item.name === publicName)?.meetingRegion;
  ctx.group = { publicName, secretStreet, publicId: visible.json?.id, hiddenId: hidden.json?.id };
  const checks = [
    check("o grupo autorizado aparece no portal", blob.includes(publicName), `HTTP ${pub.status} ${messageOf(visible)}`),
    check("o endereço residencial não publicado fica de fora", !blob.includes(secretStreet) && !blob.includes("QS 1"), hidden.status < 300 ? "oculto" : messageOf(hidden)),
    check("o ponto público é o centro da região, não uma casa", region?.latitude === REGION_17.latitude && region?.longitude === REGION_17.longitude, JSON.stringify(region ?? {})),
    check("a segunda leitura pública repete o grupo e omite a casa", JSON.stringify(again.json ?? {}).includes(publicName) && !JSON.stringify(again.json ?? {}).includes(secretStreet), `HTTP ${again.status}`),
  ];
  return done("CRIT-GRUPOS-PUBLICO", checks, "O portal mostra o encontro autorizado e esconde o endereço residencial. O ponto é regional.", "Não publicar endereço de casa.");
}

async function gruposFluxo(api, ctx) {
  const catalogToken = ctx.sessions.CONVIDADO?.token || ctx.sessions.MEMBRO.token;
  const catalog = await callApi(api, "/group-requests/catalog", { token: catalogToken });
  const group = (catalog.json?.groups ?? []).find(item => item.name === ctx.group?.publicName) ?? (catalog.json?.groups ?? [])[0];
  const requested = group
    ? await callApi(api, `/group-requests/groups/${group.id}`, { method: "POST", token: catalogToken })
    : null;
  const inbox = await callApi(api, "/group-requests/inbox", { token: ctx.sessions.PASTOR.token });
  const pending = (inbox.json?.requests ?? []).find(item => item.group?.name === ctx.group?.publicName);
  const decision = pending
    ? await callApi(api, `/group-requests/${pending.id}/decision`, { method: "POST", token: ctx.sessions.PASTOR.token, json: { approved: true } })
    : null;
  const reread = await callApi(api, "/group-requests/inbox", { token: ctx.sessions.SECRETARIA.token });
  const checks = [
    check("convidado ou membro vê o catálogo", catalog.status === 200 && Boolean(group?.id), `HTTP ${catalog.status} itens ${(catalog.json?.groups ?? []).length}`),
    check("o pedido de participação é aceito", Boolean(requested && requested.status < 300), requested ? `HTTP ${requested.status} ${messageOf(requested)}` : "sem grupo"),
    check("a liderança decide e a releitura não deixa o pedido pendente", Boolean(decision && decision.status < 300), `decisão ${decision?.status ?? "sem"} inbox secretaria ${reread.status}`),
  ];
  return done("CRIT-GRUPOS-FLUXO", checks, "Pedido sintético criado e decidido no Postgres local.", "Repetir catálogo, pedido e decisão.");
}

async function telaOutroMinisterio(webUrl, ctx, outDir) {
  const atmosfera = ctx.bySlug.atmosfera.id;
  const shot = await browse(webUrl, ctx.sessions.LIDER_LOUVOR.token, 1440, `/app/ministerios/?ministry=${atmosfera}`, outDir, "crit-rbac-url-outro-1440");
  const mobile = await browse(webUrl, ctx.sessions.LIDER_LOUVOR.token, 390, `/app/ministerios/?ministry=${atmosfera}`, outDir, "crit-rbac-url-outro-390");
  const denied = /não abre este ministério|não tem permissão|403/i.test(shot.text);
  const checks = [
    check("a URL do outro ministério não mostra a equipe", denied && !/integrantes ativos/i.test(shot.text), shot.text.slice(0, 220)),
    check("o mesmo bloqueio aparece em 390px", /não abre este ministério|não tem permissão|403/i.test(mobile.text), mobile.text.slice(0, 180)),
  ];
  return done("CRIT-RBAC-URL-OUTRO", checks, "O líder de Louvor abriu a URL de Atmosfera e a equipe permaneceu oculta.", "Repetir a URL com ministry do outro grant.");
}

async function telaEscala(api, webUrl, ctx, outDir) {
  const ministry = ctx.bySlug["louvor-demo"].id;
  const route = `/app/ministerios/?ministry=${ministry}&aba=escalas&evento=${ctx.eventId}`;
  const shot = await browse(webUrl, ctx.sessions.LIDER_LOUVOR.token, 1440, route, outDir, "crit-escala-evento-ui-1440");
  const direct = await browse(webUrl, ctx.sessions.LIDER_LOUVOR.token, 1440, "/app/eventos-gestao/", outDir, "crit-escala-evento-gestao");
  const stayed = !shot.url.includes("/eventos-gestao/");
  const scale = /Escala deste ministério no evento/i.test(shot.text);
  const managed = /inscriç|pagamentos do evento|nova modalidade/i.test(direct.text) && !/não abre|não tem permissão|indisponível/i.test(direct.text);
  const reread = await callApi(api, `/rosters/by-event/${ctx.eventId}?ministryId=${ministry}`, { token: ctx.sessions.LIDER_LOUVOR.token });
  const checks = [
    check("a aba de escalas mostra a escala ministerial do evento", scale && stayed, `${shot.url} ${shot.text.slice(0, 180)}`),
    check("a URL direta da gestão não entrega inscrições ao líder", !managed, direct.text.slice(0, 180)),
    check("a escala continua no banco depois da tela", (reread.json?.rosters ?? []).some(item => item.ministryId === ministry), `HTTP ${reread.status}`),
  ];
  return done("CRIT-ESCALA-EVENTO-UI", checks, "A tela do evento ficou em /app/ministerios/ e a gestão de inscrições não abriu para o líder.", "Repetir aba=escalas&evento e a URL /app/eventos-gestao/.");
}

async function acordeao(webUrl, ctx, outDir) {
  const desktop = await browse(webUrl, ctx.sessions.PLATFORM_ADMIN.token, 1440, "/app/acessos/", outDir, "crit-acordeao-1440");
  const readGroups = page => page.locator("div[data-section]").evaluateAll(nodes => nodes.map(node => ({
    section: node.getAttribute("data-section"),
    open: node.getAttribute("data-open"),
  })));
  await desktop.page.getByRole("button", { name: "Submenu da Secretaria" }).waitFor({ timeout: 20000 });
  const before = await readGroups(desktop.page);
  await desktop.page.getByRole("button", { name: "Submenu da Secretaria" }).click();
  await desktop.page.locator('div[data-section="secretaria"][data-open="true"]').waitFor({ timeout: 5000 }).catch(() => {});
  await desktop.page.getByRole("button", { name: "Submenu da Pastoral" }).click();
  await desktop.page.locator('div[data-section="pastoral"][data-open="true"]').waitFor({ timeout: 5000 }).catch(() => {});
  const pastoral = await readGroups(desktop.page);
  await desktop.page.screenshot({ path: path.join(outDir, "crit-acordeao-aberto-1440.png") });
  const reloaded = await browse(webUrl, ctx.sessions.PLATFORM_ADMIN.token, 1440, "/app/secretaria/pessoas/", outDir, "crit-acordeao-rota-1440");
  await reloaded.page.getByRole("button", { name: "Submenu da Secretaria" }).waitFor({ timeout: 20000 });
  const afterRoute = await readGroups(reloaded.page);
  const mobile = await browse(webUrl, ctx.sessions.PLATFORM_ADMIN.token, 390, "/app/acessos/", outDir, "crit-acordeao-390");
  await mobile.page.getByRole("button", { name: "Abrir menu" }).click();
  await mobile.page.getByRole("button", { name: "Submenu da Secretaria" }).click();
  await mobile.page.getByRole("button", { name: "Submenu da Pastoral" }).click();
  await mobile.page.locator('div[data-section="pastoral"][data-open="true"]').waitFor({ timeout: 5000 }).catch(() => {});
  const phone = {
    pastoral: await mobile.page.locator('div[data-section="pastoral"]').getAttribute("data-open"),
    secretaria: await mobile.page.locator('div[data-section="secretaria"]').getAttribute("data-open"),
  };
  await mobile.page.screenshot({ path: path.join(outDir, "crit-acordeao-390-aberto.png") });
  const closedAtStart = before.filter(item => item.open != null).every(item => item.open !== "true");
  const exclusive = pastoral.find(item => item.section === "pastoral")?.open === "true"
    && pastoral.find(item => item.section === "secretaria")?.open !== "true";
  const routeGroup = afterRoute.find(item => item.section === "secretaria")?.open === "true"
    && afterRoute.filter(item => item.section !== "secretaria" && item.open != null).every(item => item.open !== "true");
  const checks = [
    check("em Acessos os grupos começam recolhidos", closedAtStart, JSON.stringify(before)),
    check("abrir Pastoral fecha Secretaria", exclusive, JSON.stringify(pastoral)),
    check("recarregar a rota da secretaria deixa só esse grupo aberto", routeGroup, JSON.stringify(afterRoute)),
    check("o acordeão exclusivo se repete no menu de 390px", phone.pastoral === "true" && phone.secretaria !== "true", JSON.stringify(phone)),
  ];
  await desktop.context.close();
  await reloaded.context.close();
  await mobile.context.close();
  return done("CRIT-ACORDEAO", checks, "O menu do administrador recolhe os grupos e abre um de cada vez, no desktop e no mobile.", "Repetir reload e troca de rota nos dois viewports.");
}

function pngSintetico() {
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.from("qa-sintetico-png"),
  ]);
}

async function comprovantes(api, webUrl, ctx, outDir) {
  const accounts = await callApi(api, "/ledger/accounts", { token: ctx.sessions.TESOURARIA.token });
  const list = accounts.json?.accounts ?? [];
  const cash = list.find(item => item.type === "ASSET");
  const expense = list.find(item => item.type === "EXPENSE");
  const created = cash && expense
    ? await callApi(api, "/ledger/expenses", {
      method: "POST",
      token: ctx.sessions.TESOURARIA.token,
      json: {
        requestId: randomUUID(),
        entryDate: "2026-12-03",
        description: "Despesa sintética comprovante QA",
        expenseAccountId: expense.id,
        cashAccountId: cash.id,
        amountCents: 250,
      },
    })
    : null;
  const entryId = created?.json?.id;
  let upload = { status: 0 };
  let rejected = { status: 0 };
  if (entryId) {
    await callApi(api, `/ledger/entries/${entryId}/submit`, { method: "POST", token: ctx.sessions.TESOURARIA.token }).catch(() => null);
    const invalido = new FormData();
    invalido.set("file", new Blob(["comprovante sintetico"], { type: "text/plain" }), "comprovante-sintetico.txt");
    rejected = await callApi(api, `/ledger/entries/${entryId}/attachments`, { method: "POST", token: ctx.sessions.TESOURARIA.token, form: invalido });
    const form = new FormData();
    form.set("file", new Blob([pngSintetico()], { type: "image/png" }), "comprovante-sintetico.png");
    upload = await callApi(api, `/ledger/entries/${entryId}/attachments`, { method: "POST", token: ctx.sessions.TESOURARIA.token, form });
  }
  const listed = entryId
    ? await callApi(api, `/ledger/entries/${entryId}/attachments`, { token: ctx.sessions.TESOURARIA.token })
    : { status: 0, json: null };
  const denied = entryId
    ? await callApi(api, `/ledger/entries/${entryId}/attachments`, { token: ctx.sessions.MEMBRO.token })
    : { status: 0 };
  const stored = (listed.json?.attachments ?? []).length;
  const shot = await browse(webUrl, ctx.sessions.TESOURARIA.token, 1440, "/app/tesouraria/", outDir, "crit-comprovantes-1440");
  const buttonNames = await shot.page.getByRole("button").evaluateAll(nodes => nodes.map(node => (
    node.getAttribute("aria-label") || node.innerText || ""
  ).replace(/\s+/g, " ").trim()));
  const aprovacoes = buttonNames.filter(name => name.toLocaleLowerCase("pt-BR") === "aprovações");
  const fila = shot.page.getByRole("button", { name: "Ver a fila de despesas", exact: true });
  await fila.click();
  await shot.page.getByRole("button", { name: "Aprovações", exact: true }).click();
  const toggle = shot.page.getByRole("button", { name: "Comprovantes" }).first();
  await toggle.waitFor({ timeout: 15000 }).catch(() => {});
  const found = await toggle.count().catch(() => 0);
  let flow = { found: false, summary: await shot.page.locator("summary").count() };
  if (found) {
    await toggle.click();
    await shot.page.waitForTimeout(400);
    const open = await toggle.getAttribute("aria-expanded");
    const panel = await toggle.getAttribute("aria-controls");
    const visible = panel ? await shot.page.locator(`[id="${panel}"]`).evaluate(node => node.hidden === false).catch(() => false) : false;
    await toggle.click();
    await shot.page.waitForTimeout(400);
    flow = {
      found: true,
      summary: await shot.page.locator("summary").count(),
      open,
      visible,
      closed: await toggle.getAttribute("aria-expanded"),
      focused: await toggle.evaluate(node => document.activeElement === node),
    };
  }
  await shot.page.screenshot({ path: path.join(outDir, "crit-comprovantes-aberto-1440.png") });
  const mobile = await browse(webUrl, ctx.sessions.TESOURARIA.token, 390, "/app/tesouraria/", outDir, "crit-comprovantes-390");
  const mobileNames = await mobile.page.getByRole("button").evaluateAll(nodes => nodes.map(node => (
    node.getAttribute("aria-label") || node.innerText || ""
  ).replace(/\s+/g, " ").trim()));
  const checks = [
    check("há um único botão com o nome Aprovações e a visão aponta para a fila", aprovacoes.length === 1 && buttonNames.includes("Ver a fila de despesas"), `aprovações ${aprovacoes.length}; fila ${buttonNames.includes("Ver a fila de despesas")}`),
    check("o PNG sintético fica gravado e o texto puro é recusado", upload.status < 300 && stored === 1 && rejected.status === 400, `png ${upload.status}; lista ${listed.status} anexos ${stored}; texto ${rejected.status}`),
    check("o membro não lê o anexo", denied.status === 403 || denied.status === 401, `anexo membro ${denied.status}`),
    check("o comprovante abre e fecha pelo botão, sem a seta nativa", flow.found && flow.summary === 0 && flow.open === "true" && flow.visible && flow.closed === "false", JSON.stringify(flow)),
    check("fechar devolve o foco ao mesmo botão", flow.focused === true, `foco ${flow.focused}`),
    check("em 390px também existe um único Aprovações", mobileNames.filter(name => name.toLocaleLowerCase("pt-BR") === "aprovações").length === 1, mobile.text.slice(0, 140)),
  ];
  await shot.context.close();
  await mobile.context.close();
  return done("CRIT-COMPROVANTES", checks, "A fila abriu por um único Aprovações. O PNG sintético persistiu, o texto foi recusado e o membro não leu o anexo.", "Repetir o clique único, o PNG e o 403 do membro.");
}

async function telaAniversario(webUrl, ctx, outDir) {
  const shot = await browse(webUrl, ctx.sessions.SECRETARIA.token, 1440, "/app/secretaria/aniversariantes/", outDir, "crit-niver-1440");
  const acted = await shot.page.evaluate(async () => {
    const fixture = [...document.querySelectorAll("button")].find(item => (item.textContent || "").includes("Fixture"));
    fixture?.click();
    await new Promise(resolve => setTimeout(resolve, 300));
    const period = [...document.querySelectorAll("button")].find(item => /mês|mes|semana/i.test(item.textContent || ""));
    period?.click();
    const search = document.querySelector('input');
    if (search) {
      search.value = "Ana";
      search.dispatchEvent(new Event("input", { bubbles: true }));
    }
    return {
      fixture: Boolean(fixture),
      notice: /Fixture qa_birthday|nenhuma mensagem sai/i.test(document.body.innerText),
      text: document.body.innerText.slice(0, 300),
    };
  });
  await shot.page.screenshot({ path: path.join(outDir, "crit-niver-filtro-1440.png") });
  const mobile = await browse(webUrl, ctx.sessions.SECRETARIA.token, 390, "/app/secretaria/aniversariantes/", outDir, "crit-niver-390");
  const checks = [
    check("a agenda abre com filtro e a fixture identificada", acted.fixture && acted.notice, acted.text),
    check("o mesmo endereço cabe em 390px", mobile.text.includes("Aniversariantes"), mobile.text.slice(0, 140)),
  ];
  await shot.context.close();
  await mobile.context.close();
  return done("CRIT-NIVER-LISTA", checks, "A secretaria filtrou a agenda e abriu a fixture identificada, sem pessoa real.", "Repetir o filtro da fixture.");
}

async function telaWhatsapp(webUrl, ctx, outDir) {
  const shot = await browse(webUrl, ctx.sessions.SECRETARIA.token, 1440, "/app/secretaria/aniversariantes/", outDir, "crit-whatsapp-1440");
  const flow = await shot.page.evaluate(async () => {
    const fixture = [...document.querySelectorAll("button")].find(item => (item.textContent || "").includes("Fixture"));
    fixture?.click();
    await new Promise(resolve => setTimeout(resolve, 300));
    const prepare = [...document.querySelectorAll("button")].find(item => /Preparar mensagem/i.test(item.textContent || ""));
    prepare?.click();
    await new Promise(resolve => setTimeout(resolve, 300));
    const box = document.querySelector('input[type="checkbox"]');
    if (box && !box.checked) box.click();
    await new Promise(resolve => setTimeout(resolve, 200));
    const register = [...document.querySelectorAll("button")].find(item => /Registrar no sandbox/i.test(item.textContent || ""));
    register?.click();
    await new Promise(resolve => setTimeout(resolve, 800));
    const modal = document.querySelector("[data-whatsapp-adapter]");
    return {
      text: (modal?.textContent || document.body.innerText).slice(0, 500),
      register: Boolean(register),
      adapter: modal?.getAttribute("data-whatsapp-adapter") || "",
      status: document.querySelector("[role=status]")?.textContent || "",
    };
  });
  const verdict = whatsappVerdict(shot.hits);
  const integration = whatsappIntegrationVerdict({
    adapter: flow.adapter === "sandbox" || flow.adapter === "noop" ? flow.adapter : (/sandbox/i.test(flow.text) ? "sandbox" : ""),
    externalDelivery: false,
  });
  await shot.page.screenshot({ path: path.join(outDir, "crit-whatsapp-preview-1440.png") });
  await shot.context.close();
  const transmitted = verdict.external > 0 || integration.externalDelivery === true;
  const checks = [
    check("nenhum pedido saiu para wa.me, API do WhatsApp ou Graph", verdict.external === 0 && !transmitted, `${verdict.external}`),
    check("o sandbox local não se apresenta como entrega externa", !integration.realIntegration, `adaptador ${flow.adapter || integration.adapter}; botão ${flow.register}`),
  ];
  const absence = externalAbsenceVerdict({ transmitted });
  if (absence.status === "FAIL" || checks.some(item => !item.ok)) {
    return done("CRIT-NIVER-WHATSAPP", checks, "Houve pedido externo ou a tela afirmou entrega real.", "Não transmitir mensagem. O sandbox não pode virar PASS.");
  }
  return foraDeEscopo(
    "CRIT-NIVER-WHATSAPP",
    `Decisão de 03/12: WhatsApp fica fora de escopo. Pedidos externos: 0. Adaptador observado: ${flow.adapter || integration.adapter || "não identificado"}. Botão de sandbox: ${flow.register}. O canal julgado é a central do aplicativo. Texto: ${flow.text.slice(0, 180)}`,
    "DECISAO_03_12_FORA_DE_ESCOPO",
    checks,
  );
}

async function telaMapa(webUrl, ctx, outDir) {
  const shot = await browse(webUrl, ctx.sessions.SECRETARIA.token, 1440, "/app/secretaria/pessoas/mapa/", outDir, "crit-mapa-1440");
  const marker = await shot.page.evaluate(() => ({
    precision: document.querySelector("[data-map-precision]")?.getAttribute("data-map-precision") ?? "",
    canvas: Boolean(document.querySelector("canvas, svg")),
    text: document.body.innerText.slice(0, 240),
  }));
  const mobile = await browse(webUrl, ctx.sessions.SECRETARIA.token, 390, "/app/secretaria/pessoas/mapa/", outDir, "crit-mapa-390");
  const checks = [
    check("o mapa declara precisão de região administrativa", marker.precision === "administrative-region", marker.precision || marker.text),
    check("há superfície gráfica e a rua sintética não aparece como casa", marker.canvas && !marker.text.includes("Rua Sintética"), marker.text),
    check("a mesma tela abre em 390px", mobile.text.length > 40, mobile.text.slice(0, 140)),
  ];
  await shot.context.close();
  await mobile.context.close();
  return done("CRIT-MAPA-TELA", checks, "A tela mostra o mapa regional. O geocódigo real continua separado e não aprovado.", "Não usar o centro da RA como prova de geocódigo.");
}

async function browse(webUrl, token, width, route, outDir, name) {
  const { chromium } = await import("playwright");
  const browser = await chromium.launch({ headless: true, channel: "chrome" });
  const context = await browser.newContext({ viewport: { width, height: width < 700 ? 844 : 900 } });
  if (token) await context.addInitScript(value => window.sessionStorage.setItem("idbrf_demo_token", value), token);
  const page = await context.newPage();
  const hits = [];
  page.on("request", request => hits.push(request.url()));
  await page.goto(new URL(route, webUrl).toString(), { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForTimeout(1500);
  fs.mkdirSync(outDir, { recursive: true });
  await page.screenshot({ path: path.join(outDir, `${name}.png`) }).catch(() => {});
  const text = await page.locator("body").innerText().catch(() => "");
  const closeContext = context.close.bind(context);
  context.close = async () => {
    await Promise.race([closeContext(), new Promise(resolve => setTimeout(resolve, 4000))]).catch(() => {});
    await Promise.race([browser.close(), new Promise(resolve => setTimeout(resolve, 4000))]).catch(() => {});
  };
  return { browser, context, page, hits, text, url: page.url() };
}

async function withPrisma(productRoot, databaseUrl, fn) {
  const require = createRequire(path.join(productRoot, "package.json"));
  const { PrismaClient } = require("@prisma/client");
  const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  try {
    return await fn(prisma);
  } finally {
    await prisma.$disconnect();
  }
}

function walk(root, depth, dir = root, found = []) {
  if (depth > 5 || !fs.existsSync(dir)) return found;
  for (const name of fs.readdirSync(dir)) {
    if (name === "node_modules" || name === ".git" || name === "reports" || name === ".next") continue;
    const full = path.join(dir, name);
    let stat;
    try {
      stat = fs.statSync(full);
    } catch {
      continue;
    }
    if (stat.isDirectory()) walk(root, depth + 1, full, found);
    else found.push(path.relative(root, full));
  }
  return found;
}

export { localSeedPassword, telaWhatsapp };
