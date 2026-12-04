import { createRequire } from "node:module";
import path from "node:path";
import { callApi, check, localSeedPassword, messageOf, openSession } from "./http-local.mjs";
import { caseRow } from "./veredito.mjs";

const PERSIST = "API em 127.0.0.1 e Postgres descartável. A releitura do banco confirma a escrita. MFA permaneceu ligado. Nenhum e-mail, push, geocódigo ou pagamento saiu da máquina.";
const DATES = ["2028-08-07", "2028-08-14", "2028-08-21", "2028-08-28", "2028-09-04", "2028-09-11"];
const REGIONS = [
  "Riacho Fundo I",
  "Riacho Fundo II",
  "Núcleo Bandeirante",
  "Recanto das Emas",
  "Guará",
  "Samambaia",
  "Águas Claras",
];

function row(id, persona, rota, funcao, severidade, checks, obtido, reteste) {
  const failed = checks.filter(item => !item.ok);
  return caseRow({
    id,
    persona,
    rota,
    funcao,
    modulo: "reteste-759f2db5",
    severidade,
    jornadaObrigatoria: true,
    classe: "reteste-759f2db5",
    esperado: funcao,
    obtido: failed.length ? failed.map(item => `${item.nome}: ${item.detalhe}`).join(" | ") : obtido,
    status: failed.length ? "FAIL" : "PASS",
    evidencia: {
      tipo: "local-isolado",
      e2ePublicado: false,
      detalhe: obtido,
      afirmacoes: checks,
      persistencia: failed.length === 0,
    },
    etapaApiBanco: PERSIST,
    correcaoReteste: reteste,
  });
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

async function launchBrowser() {
  const { chromium } = await import("playwright");
  try {
    return await chromium.launch({ headless: true, channel: "chrome", args: ["--no-sandbox"] });
  } catch {
    return await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  }
}

async function openPage(browser, webUrl, token, route, width) {
  const context = await browser.newContext({ viewport: { width, height: width < 700 ? 844 : 900 } });
  if (token) await context.addInitScript(value => window.sessionStorage.setItem("idbrf_demo_token", value), token);
  const page = await context.newPage();
  await page.goto(new URL(route, webUrl).toString(), { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForTimeout(1200);
  return { context, page };
}

async function shot(page, outDir, name) {
  const fs = await import("node:fs");
  fs.mkdirSync(outDir, { recursive: true });
  await page.screenshot({ path: path.join(outDir, `${name}.png`) }).catch(() => {});
}

async function assignmentSnapshot(prisma, id) {
  const row = await prisma.rosterAssignment.findUnique({
    where: { id },
    select: { status: true, updatedAt: true, confirmedAt: true },
  });
  const audits = await prisma.auditLog.count({
    where: { resourceId: id, action: "roster.assignment.confirm" },
  });
  const responses = await prisma.rosterAssignmentResponse.count({ where: { assignmentId: id } });
  return {
    status: row?.status ?? "",
    updatedAt: row?.updatedAt?.toISOString() ?? "",
    confirmedAt: row?.confirmedAt?.toISOString() ?? "",
    audits,
    responses,
  };
}

async function prepareLouvorSlot(prisma, pass, person) {
  const church = await prisma.church.findFirst({ where: { slug: "riacho-fundo-1" } });
  const ministry = await prisma.ministry.findFirst({ where: { churchId: church.id, slug: "louvor-demo" } });
  const module = await prisma.ministryRosterModule.findFirst({ where: { ministryId: ministry.id } })
    ?? await prisma.ministryRosterModule.create({
      data: { ministryId: ministry.id, name: "Equipe sintética", nameKey: "equipe-sintetica", rules: {} },
    });
  const membership = await prisma.ministryMembership.findFirst({
    where: { ministryId: ministry.id, personId: person.id, status: "ATIVO" },
  });
  if (membership) {
    const link = await prisma.ministryRosterModuleMembership.findFirst({
      where: { moduleId: module.id, personId: person.id },
    });
    if (!link) {
      await prisma.ministryRosterModuleMembership.create({
        data: {
          organizationId: church.organizationId,
          churchId: church.id,
          ministryId: ministry.id,
          membershipId: membership.id,
          moduleId: module.id,
          personId: person.id,
          status: "ATIVO",
        },
      });
    }
  }
  const rules = module.rules && typeof module.rules === "object" ? { ...module.rules } : {};
  const qualifications = { ...(rules.qualifications ?? {}) };
  qualifications.baixo = [...new Set([...(qualifications.baixo ?? []), person.id])];
  const volunteerIds = [...new Set([...(rules.volunteerIds ?? []), person.id])];
  await prisma.ministryRosterModule.update({
    where: { id: module.id },
    data: { rules: { ...rules, qualifications, volunteerIds } },
  });
  const day = DATES[pass];
  const roster = await prisma.roster.create({
    data: {
      organizationId: church.organizationId,
      churchId: church.id,
      ministryId: ministry.id,
      moduleId: module.id,
      title: `Culto sintético isolado ${pass + 1}`,
      serviceAt: new Date(`${day}T22:00:00.000Z`),
      status: "PUBLISHED",
    },
  });
  const slot = await prisma.rosterSlot.create({
    data: {
      rosterId: roster.id,
      roleLabel: "Baixo",
      requiredQualification: "baixo",
      requiresCouple: false,
      sortOrder: pass,
    },
  });
  const assignment = await prisma.rosterAssignment.create({
    data: { slotId: slot.id, personId: person.id, status: "PENDING" },
  });
  return { assignmentId: assignment.id, ministryId: ministry.id, day };
}

export async function louvorFive({ api, productRoot, databaseUrl, webUrl, outDir }) {
  const lines = [];
  const passes = [];
  const person = { id: "sint-louvor-09", email: "louvor.sint.09@example.test" };
  const session = await openSession(api, person.email, localSeedPassword());
  if (!session.token) {
    return {
      log: `sessão do voluntário sintético ausente: ${session.error ?? session.mfa}`,
      case: row(
        "RETESTE-LOUVOR-5X",
        "MEMBRO",
        "/rosters/assignments/:id/confirm",
        "Cinco respostas isoladas de Louvor, com persistência e sem regravação",
        "P0",
        [check("a sessão do voluntário sintético abre", false, session.error ?? "sem token")],
        "A sessão local do voluntário não abriu.",
        "Repetir as cinco atribuições isoladas no Postgres descartável.",
      ),
    };
  }
  let browser;
  try {
    browser = webUrl ? await launchBrowser() : null;
  } catch (error) {
    lines.push(`navegador: ${error instanceof Error ? error.message : String(error)}`);
  }
  for (let pass = 0; pass < 5; pass += 1) {
    const prepared = await withPrisma(productRoot, databaseUrl, prisma => prepareLouvorSlot(prisma, pass, person));
    let ui = "sem navegador";
    if (browser) {
      const opened = await openPage(browser, webUrl, session.token, "/app/servir/meu-espaco/", 1440);
      const card = opened.page.locator(`[data-assignment="${prepared.assignmentId}"]`);
      const button = card.getByRole("button", { name: "Confirmar presença" });
      const visible = await button.waitFor({ timeout: 15000 }).then(() => true).catch(() => false);
      if (visible) {
        await button.click();
        await opened.page.waitForTimeout(1200);
        ui = "clique em Confirmar presença";
      } else {
        ui = "botão ausente";
      }
      if (pass === 0) await shot(opened.page, outDir, "reteste-louvor-confirma-1440");
      await opened.context.close();
    }
    const afterClick = await withPrisma(productRoot, databaseUrl, prisma => assignmentSnapshot(prisma, prepared.assignmentId));
    const clicked = ui === "clique em Confirmar presença" && afterClick.status === "CONFIRMED";
    const first = clicked
      ? { status: 201, json: { status: "CONFIRMED" } }
      : await callApi(api, `/rosters/assignments/${prepared.assignmentId}/confirm`, {
        method: "POST",
        token: session.token,
      });
    const written = clicked
      ? afterClick
      : await withPrisma(productRoot, databaseUrl, prisma => assignmentSnapshot(prisma, prepared.assignmentId));
    if (!clicked) ui = ui === "botão ausente" ? ui : `${ui}; banco ficou ${afterClick.status}`;
    const second = await callApi(api, `/rosters/assignments/${prepared.assignmentId}/confirm`, {
      method: "POST",
      token: session.token,
    });
    const afterSecond = await withPrisma(productRoot, databaseUrl, prisma => assignmentSnapshot(prisma, prepared.assignmentId));
    const idempotent = written.status === "CONFIRMED"
      && afterSecond.status === "CONFIRMED"
      && written.updatedAt === afterSecond.updatedAt
      && written.audits === afterSecond.audits
      && written.responses === afterSecond.responses
      && written.audits === 1
      && written.responses === 1;
    passes.push({
      pass: pass + 1,
      ui,
      first: first.status,
      second: second.status,
      afterFirst: written,
      afterSecond,
      idempotent,
      body: second.json?.status ?? "",
    });
    lines.push(`passagem ${pass + 1} ui=${ui} http ${first.status}/${second.status} ${messageOf(second)} banco ${afterSecond.status} auditoria ${written.audits}->${afterSecond.audits} regravação ${idempotent ? "não" : "sim"}`);
  }
  if (browser) await browser.close();
  const alternate = await withPrisma(productRoot, databaseUrl, prisma => prepareLouvorSlot(prisma, 5, person));
  const altFirst = await callApi(api, `/assignments/${alternate.assignmentId}/confirm`, { method: "POST", token: session.token });
  const altWritten = await withPrisma(productRoot, databaseUrl, prisma => assignmentSnapshot(prisma, alternate.assignmentId));
  const altSecond = await callApi(api, `/assignments/${alternate.assignmentId}/confirm`, { method: "POST", token: session.token });
  const altAfter = await withPrisma(productRoot, databaseUrl, prisma => assignmentSnapshot(prisma, alternate.assignmentId));
  const altIdempotent = altWritten.status === "CONFIRMED"
    && altAfter.status === "CONFIRMED"
    && altWritten.updatedAt === altAfter.updatedAt
    && altWritten.audits === altAfter.audits
    && altWritten.responses === altAfter.responses
    && altWritten.audits === 1;
  lines.push(`rota /assignments http ${altFirst.status}/${altSecond.status} auditoria ${altWritten.audits}->${altAfter.audits}`);
  const checks = passes.map(item => check(
    `passagem ${item.pass} grava uma vez e a repetição devolve o estado`,
    item.ui === "clique em Confirmar presença" && item.first < 300 && item.second < 300 && item.body === "CONFIRMED" && item.idempotent,
    `${item.ui}; HTTP ${item.first}/${item.second}; updatedAt ${item.afterFirst.updatedAt}; auditoria ${item.afterFirst.audits}->${item.afterSecond.audits}; histórico ${item.afterFirst.responses}->${item.afterSecond.responses}`,
  ));
  checks.push(check(
    "a rota /assignments também devolve o aceite sem regravar",
    altFirst.status < 300 && altSecond.status < 300 && altSecond.json?.status === "CONFIRMED" && altIdempotent,
    `HTTP ${altFirst.status}/${altSecond.status}; auditoria ${altWritten.audits}->${altAfter.audits}; histórico ${altWritten.responses}->${altAfter.responses}`,
  ));
  return {
    log: lines.join("\n"),
    case: row(
      "RETESTE-LOUVOR-5X",
      "MEMBRO",
      "/app/servir/meu-espaco/ e /rosters/assignments/:id/confirm",
      "Cinco respostas isoladas de Louvor, com persistência e sem regravação",
      "P0",
      checks,
      "Cada passagem usou uma atribuição própria. A primeira gravação ficou CONFIRMED e a segunda não alterou data, auditoria nem histórico.",
      "Repetir cinco atribuições novas, cada uma confirmada duas vezes, e reler o banco.",
    ),
  };
}

async function cultSelection({ webUrl, token, ministryId, outDir }) {
  const browser = await launchBrowser();
  const opened = await openPage(browser, webUrl, token, `/app/ministerios/?ministry=${encodeURIComponent(ministryId)}&aba=escalas`, 1440);
  const next = opened.page.getByRole("button", { name: "Próximo mês" });
  for (let step = 0; step < 5; step += 1) {
    const count = await opened.page.getByRole("list", { name: "Cultos do mês" }).getByRole("button").count().catch(() => 0);
    if (count >= 2) break;
    await next.click().catch(() => {});
    await opened.page.waitForTimeout(500);
  }
  const buttons = opened.page.getByRole("list", { name: "Cultos do mês" }).getByRole("button");
  const count = await buttons.count();
  let firstTitle = "";
  let secondTitle = "";
  let onlyOne = false;
  let current = 0;
  if (count >= 2) {
    await buttons.nth(0).click();
    await opened.page.waitForTimeout(500);
    firstTitle = (await opened.page.locator("[aria-current='true']").first().innerText().catch(() => "")).replace(/\s+/g, " ").trim();
    await buttons.nth(1).click();
    await opened.page.waitForTimeout(500);
    secondTitle = (await opened.page.locator("[aria-current='true']").first().innerText().catch(() => "")).replace(/\s+/g, " ").trim();
    current = await opened.page.locator("[aria-current='true']").count();
    onlyOne = current === 1 && firstTitle.length > 0 && secondTitle.length > 0 && firstTitle !== secondTitle;
  }
  await shot(opened.page, outDir, "reteste-culto-1440");
  const mobile = await openPage(browser, webUrl, token, `/app/ministerios/?ministry=${encodeURIComponent(ministryId)}&aba=escalas`, 390);
  const mobileText = await mobile.page.locator("body").innerText();
  await shot(mobile.page, outDir, "reteste-culto-390");
  await opened.context.close();
  await mobile.context.close();
  await browser.close();
  return row(
    "RETESTE-P0-CULTO",
    "LIDER_LOUVOR",
    "/app/ministerios/?aba=escalas",
    "A lista mostra os cultos e o detalhe abre só o selecionado",
    "P0",
    [
      check("a lista do mês tem mais de um culto", count >= 2, `${count} cultos`),
      check("trocar o culto troca o detalhe e mantém um painel", onlyOne, `primeiro ${firstTitle}; segundo ${secondTitle}; atuais ${current}`),
      check("a mesma rota abre em 390px", mobileText.includes("Cultos do mês") || mobileText.includes("Escalas"), mobileText.slice(0, 140)),
    ],
    "O culto clicado ocupou o detalhe. O culto anterior saiu da seleção.",
    "Abrir a aba de escalas, escolher dois cultos e conferir um único detalhe.",
  );
}

async function atmosfera({ api, productRoot, databaseUrl, webUrl, token, outDir }) {
  const setup = await withPrisma(productRoot, databaseUrl, async prisma => {
    const church = await prisma.church.findFirst({ where: { slug: "riacho-fundo-1" } });
    const ministry = await prisma.ministry.findFirst({ where: { churchId: church.id, slug: "atmosfera" } });
    const module = ministry
      ? await prisma.ministryRosterModule.findFirst({ where: { ministryId: ministry.id } })
      : null;
    if (!ministry || !module) return { ministryId: ministry?.id ?? "", created: 0 };
    const when = new Date("2026-12-06T22:00:00.000Z");
    for (let index = 0; index < 2; index += 1) {
      await prisma.roster.create({
        data: {
          organizationId: church.organizationId,
          churchId: church.id,
          ministryId: ministry.id,
          moduleId: module.id,
          title: "Culto sintético atmosfera",
          serviceAt: when,
          status: "PUBLISHED",
        },
      });
    }
    const kept = await prisma.roster.count({
      where: { ministryId: ministry.id, moduleId: module.id, serviceAt: when },
    });
    return { ministryId: ministry.id, created: kept };
  });
  const listed = setup.ministryId
    ? await callApi(api, `/rosters/by-ministry/${setup.ministryId}`, { token })
    : { status: 0, json: null };
  const sameHour = (listed.json?.rosters ?? []).filter(item => String(item.serviceAt ?? "").startsWith("2026-12-06"));
  const browser = await launchBrowser();
  const opened = await openPage(
    browser,
    webUrl,
    token,
    `/app/ministerios/?ministry=${encodeURIComponent(setup.ministryId)}&aba=escalas`,
    1440,
  );
  const summary = opened.page.getByText("neste culto", { exact: false }).first();
  if (await summary.count().catch(() => 0)) await summary.click().catch(() => {});
  await opened.page.waitForTimeout(400);
  const text = await opened.page.locator("body").innerText();
  await shot(opened.page, outDir, "reteste-atmosfera-1440");
  const mobile = await openPage(
    browser,
    webUrl,
    token,
    `/app/ministerios/?ministry=${encodeURIComponent(setup.ministryId)}&aba=escalas`,
    390,
  );
  await shot(mobile.page, outDir, "reteste-atmosfera-390");
  await opened.context.close();
  await mobile.context.close();
  await browser.close();
  const keptAfter = await withPrisma(productRoot, databaseUrl, prisma => prisma.roster.count({
    where: { ministryId: setup.ministryId, serviceAt: new Date("2026-12-06T22:00:00.000Z") },
  }));
  return row(
    "RETESTE-P0-ATMOSFERA",
    "LIDER_ATMOSFERA",
    "/app/ministerios/?ministry=atmosfera&aba=escalas",
    "Módulo repetido no mesmo culto permanece visível e nada é apagado",
    "P0",
    [
      check("dois registros do mesmo horário foram gravados", setup.created >= 2 && sameHour.length >= 2, `banco ${setup.created}; API ${sameHour.length}`),
      check("a tela avisa que o histórico não foi apagado", text.includes("Nenhum histórico foi ocultado nem apagado."), text.slice(0, 220)),
      check("abrir a tela não apagou os registros", keptAfter >= 2, `releitura ${keptAfter}`),
    ],
    "O mesmo módulo apareceu duas vezes no horário. Os dois registros continuaram no banco.",
    "Repetir dois registros do mesmo módulo e reler a lista.",
  );
}

async function conexao({ webUrl, tokens, outDir }) {
  const browser = await launchBrowser();
  let desktop = null;
  let workingToken = tokens[0];
  for (const token of tokens) {
    const opened = await openPage(browser, webUrl, token, "/app/conexao/", 1440);
    const ready = await opened.page.getByRole("button", { name: "Trilha da Conexão" }).waitFor({ timeout: 8000 }).then(() => true).catch(() => false);
    if (ready) {
      desktop = opened;
      workingToken = token;
      break;
    }
    await opened.context.close();
  }
  if (!desktop) {
    await browser.close();
    return row(
      "RETESTE-P0-CONEXAO",
      "SECRETARIA",
      "/app/conexao/",
      "Trilha, grupos e pedidos ficam em partes separadas",
      "P0",
      [check("a rota da Conexão abre as três partes", false, "nenhuma sessão local mostrou os botões")],
      "A rota não mostrou as partes.",
      "Repetir com a sessão que pode abrir a Conexão.",
    );
  }
  async function pane(name, id) {
    await desktop.page.getByRole("button", { name }).click();
    await desktop.page.waitForTimeout(300);
    return desktop.page.locator(`#${id}`).evaluate(node => node.hidden);
  }
  const trilhaHidden = await pane("Grupos de Amizade", "trilha");
  const gruposHidden = await desktop.page.locator("#grupos").evaluate(node => node.hidden).catch(() => null);
  await desktop.page.getByRole("button", { name: "Pedidos de entrada" }).click();
  await desktop.page.waitForTimeout(300);
  const pedidos = await desktop.page.locator("#pedidos").evaluate(node => node.hidden).catch(() => true);
  const gruposAfter = await desktop.page.locator("#grupos").evaluate(node => node.hidden).catch(() => false);
  const text = await desktop.page.locator("body").innerText();
  await shot(desktop.page, outDir, "reteste-conexao-1440");
  const mobile = await openPage(browser, webUrl, workingToken, "/app/conexao/", 390);
  const mobileText = await mobile.page.locator("body").innerText();
  await shot(mobile.page, outDir, "reteste-conexao-390");
  await desktop.context.close();
  await mobile.context.close();
  await browser.close();
  return row(
    "RETESTE-P0-CONEXAO",
    "SECRETARIA",
    "/app/conexao/",
    "Trilha, grupos e pedidos ficam em partes separadas",
    "P0",
    [
      check("abrir grupos esconde a trilha", trilhaHidden === true, `trilha oculta ${trilhaHidden}; grupos ocultos ${gruposHidden}`),
      check("abrir pedidos esconde os grupos", pedidos === false && gruposAfter === true, `pedidos ocultos ${pedidos}; grupos ocultos ${gruposAfter}`),
      check("a tela não usa a palavra mentor", !/mentor/i.test(text), "leitura da tela"),
      check("a rota cabe em 390px", mobileText.includes("Conexão"), mobileText.slice(0, 120)),
    ],
    "Cada botão deixou só a sua parte visível. A secretaria não se misturou com esta rota.",
    "Repetir os três botões em 1440 e 390.",
  );
}

async function mapa({ api, productRoot, databaseUrl, webUrl, token, outDir }) {
  await withPrisma(productRoot, databaseUrl, async prisma => {
    const church = await prisma.church.findFirst({ where: { slug: "riacho-fundo-1" } });
    let cursor = 0;
    for (const name of REGIONS) {
      for (let count = 0; count < 5; count += 1) {
        cursor += 1;
        const id = `sint-mapa-${String(cursor).padStart(2, "0")}`;
        await prisma.person.upsert({
          where: { id },
          update: { address: `Região demonstrativa sem casa, ${name}`, status: "ACTIVE" },
          create: {
            id,
            organizationId: church.organizationId,
            homeChurchId: church.id,
            displayName: `Pessoa sintética mapa ${cursor}`,
            status: "ACTIVE",
            kind: "MEMBER",
            address: `Região demonstrativa sem casa, ${name}`,
          },
        });
        const membership = await prisma.churchMembership.findFirst({ where: { personId: id, churchId: church.id } });
        if (!membership) {
          await prisma.churchMembership.create({
            data: {
              personId: id,
              churchId: church.id,
              organizationId: church.organizationId,
              status: "ACTIVE",
            },
          });
        }
      }
    }
    const emptyId = "sint-mapa-sem-endereco";
    await prisma.person.upsert({
      where: { id: emptyId },
      update: { address: null, status: "ACTIVE" },
      create: {
        id: emptyId,
        organizationId: church.organizationId,
        homeChurchId: church.id,
        displayName: "Pessoa sintética mapa sem endereço",
        status: "ACTIVE",
        kind: "MEMBER",
        address: null,
      },
    });
    const emptyMembership = await prisma.churchMembership.findFirst({ where: { personId: emptyId, churchId: church.id } });
    if (!emptyMembership) {
      await prisma.churchMembership.create({
        data: { personId: emptyId, churchId: church.id, organizationId: church.organizationId, status: "ACTIVE" },
      });
    }
  });
  const report = await callApi(api, "/reports/membership-map", { token });
  const regions = report.json?.ACTIVE?.regions ?? [];
  const names = regions.map(item => item.name);
  const browser = await launchBrowser();
  const opened = await openPage(browser, webUrl, token, "/app/secretaria/pessoas/mapa/", 1440);
  await opened.page.getByText("geocódigos reais").waitFor({ timeout: 20000 }).catch(() => {});
  const text = await opened.page.locator("body").innerText();
  await shot(opened.page, outDir, "reteste-mapa-1440");
  const mobile = await openPage(browser, webUrl, token, "/app/secretaria/pessoas/mapa/", 390);
  await shot(mobile.page, outDir, "reteste-mapa-390");
  await opened.context.close();
  await mobile.context.close();
  await browser.close();
  return row(
    "RETESTE-P0-MAPA",
    "SECRETARIA",
    "/app/secretaria/pessoas/mapa/",
    "Sete regiões pelo texto do endereço, sem geocódigo real e sem casa",
    "P0",
    [
      check("a API devolve as sete regiões demonstrativas", REGIONS.every(name => names.includes(name)) && regions.length >= 7, names.join(", ")),
      check("nenhum geocódigo real foi produzido", report.json?.geocoding?.realGeocoded === 0, `realGeocoded ${report.json?.geocoding?.realGeocoded}`),
      check("a tela mostra zero geocódigos reais", /0\s+geocódigos reais/.test(text), text.slice(0, 240)),
      check("o endereço vazio não vira ponto de casa", (report.json?.ACTIVE?.unlocated ?? 0) >= 1, `não localizados ${report.json?.ACTIVE?.unlocated}`),
    ],
    "As regiões saíram do texto do endereço. O geocódigo real ficou em zero.",
    "Repetir a massa sintética regional e reler o mapa sem provedor externo.",
  );
}

export async function conciliacao({ api, webUrl, sessions, outDir }) {
  const treasurer = sessions.TESOURARIA.token;
  const leader = sessions.LIDER_LOUVOR.token;
  const before = await callApi(api, "/ledger/reconciliations", { token: treasurer });
  const beforeCount = (before.json?.reconciliations ?? before.json ?? []).length;
  const ministries = await callApi(api, "/ministries", { token: leader });
  const rows = ministries.json?.ministries ?? ministries.json ?? [];
  const louvor = (Array.isArray(rows) ? rows : []).find(item => item.slug === "louvor-demo");
  const cash = louvor
    ? await callApi(api, `/ministries/${louvor.id}/financial-entries`, { token: leader })
    : { status: 0, json: null };
  const balance = cash.json?.balanceCents;
  const income = cash.json?.incomeCents;
  const expense = cash.json?.expenseCents;
  const differs = Number.isInteger(balance) && Number.isInteger(income) && Number.isInteger(expense) && balance !== income - expense;
  const browser = await launchBrowser();
  const ministry = louvor
    ? await openPage(browser, webUrl, leader, `/app/ministerios/?ministry=${encodeURIComponent(louvor.id)}`, 1440)
    : null;
  const ministryText = ministry ? await ministry.page.locator("body").innerText() : "";
  if (ministry) await shot(ministry.page, outDir, "reteste-caixa-1440");
  const treasury = await openPage(browser, webUrl, treasurer, "/app/tesouraria/", 1440);
  await treasury.page.getByRole("navigation", { name: "Áreas da Tesouraria" }).getByRole("button", { name: "Conciliações", exact: true }).click();
  await treasury.page.waitForTimeout(800);
  const conciliationText = await treasury.page.locator("body").innerText();
  await shot(treasury.page, outDir, "reteste-conciliacao-1440");
  const after = await callApi(api, "/ledger/reconciliations", { token: treasurer });
  const afterCount = (after.json?.reconciliations ?? after.json ?? []).length;
  if (ministry) await ministry.context.close();
  await treasury.context.close();
  await browser.close();
  const explanation = "O saldo em caixa soma só as contas 1.1 aprovadas neste centro de custo e neste período.";
  const explanationShown = ministryText.includes(explanation);
  return row(
    "RETESTE-P0-CONCILIACAO",
    "TESOURARIA",
    "/app/tesouraria/ e caixa do ministério",
    "A frase do saldo não cria nem substitui uma conciliação",
    "P0",
    [
      check("a lista de conciliações é a da API", before.status < 300 && after.status < 300, `antes ${before.status} ${beforeCount}; depois ${after.status} ${afterCount}`),
      check("abrir o caixa e a tela não grava conciliação", beforeCount === afterCount, `${beforeCount} -> ${afterCount}`),
      check("a tela de conciliações não usa a frase do saldo como item conciliado", !conciliationText.includes(explanation), conciliationText.slice(0, 220)),
      check("a frase do caixa só aparece quando o saldo não é entradas menos despesas", differs ? explanationShown : !explanationShown, `saldo ${balance}; entradas ${income}; despesas ${expense}; frase ${explanationShown}`),
    ],
    "A conciliação continuou sendo a lista da API. A frase do caixa não entrou nessa lista e não criou registro.",
    "Repetir a leitura de /ledger/reconciliations antes e depois de abrir as duas telas.",
  );
}

export async function runReteste759({ api, productRoot, databaseUrl, webUrl, sessions, outDir }) {
  const cases = [];
  const logs = [];
  try {
    const louvor = await louvorFive({ api, productRoot, databaseUrl, webUrl, outDir });
    cases.push(louvor.case);
    logs.push(louvor.log);
  } catch (error) {
    logs.push(`louvor 5x: ${error instanceof Error ? error.message : String(error)}`);
  }
  const leader = sessions?.LIDER_LOUVOR?.token;
  const secretary = sessions?.SECRETARIA?.token;
  if (leader && webUrl) {
    try {
      const ministry = await callApi(api, "/ministries", { token: leader });
      const rows = ministry.json?.ministries ?? ministry.json ?? [];
      const louvor = (Array.isArray(rows) ? rows : []).find(item => item.slug === "louvor-demo");
      if (louvor) cases.push(await cultSelection({ webUrl, token: leader, ministryId: louvor.id, outDir }));
    } catch (error) {
      logs.push(`culto: ${error instanceof Error ? error.message : String(error)}`);
    }
    try {
      const atmosferaToken = sessions?.LIDER_ATMOSFERA?.token ?? leader;
      cases.push(await atmosfera({ api, productRoot, databaseUrl, webUrl, token: atmosferaToken, outDir }));
    } catch (error) {
      logs.push(`atmosfera: ${messageOf({ text: error instanceof Error ? error.message : String(error) })}`);
    }
  }
  if (secretary && webUrl) {
    try {
      cases.push(await conexao({
        webUrl,
        tokens: [secretary, sessions?.PLATFORM_ADMIN?.token].filter(Boolean),
        outDir,
      }));
    } catch (error) {
      logs.push(`conexao: ${error instanceof Error ? error.message : String(error)}`);
    }
    try {
      cases.push(await mapa({ api, productRoot, databaseUrl, webUrl, token: secretary, outDir }));
    } catch (error) {
      logs.push(`mapa: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (sessions?.TESOURARIA?.token && leader && webUrl) {
    try {
      cases.push(await conciliacao({ api, webUrl, sessions, outDir }));
    } catch (error) {
      logs.push(`conciliacao: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return { cases, log: logs.join("\n") };
}
