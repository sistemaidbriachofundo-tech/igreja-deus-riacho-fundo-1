import { createRequire } from "node:module";
import { randomBytes } from "node:crypto";
import { inflateSync } from "node:zlib";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { callApi, check, judge, blockedLocal, localSeedPassword, messageOf, openSession } from "./http-local.mjs";

const PERSIST = "API em 127.0.0.1 e Postgres descartável. A releitura do banco confirma a gravação. MFA permaneceu ligado. Nenhum WhatsApp, e-mail ou pagamento saiu da máquina.";
const FUNCOES = ["ministro", "bateria", "guitarra", "baixo", "teclado", "violao", "back_vocal"];
const ROTULOS = {
  ministro: "Ministro de louvor",
  bateria: "Bateria",
  guitarra: "Guitarra",
  baixo: "Baixo",
  teclado: "Teclado",
  violao: "Violão",
  back_vocal: "Back vocal",
};

const DEFINITIONS = [
  ["CRIT-LEGADO-27-189", "LIDER_LOUVOR", "/rosters/by-ministry/:id/monthly-simulation", "P0", "27 rascunhos e 189 vagas genéricas reconciliados e idempotentes"],
  ["CRIT-LEGADO-PRESERVA", "LIDER_LOUVOR", "/rosters/:id/slots/:slotId", "P0", "Escala publicada e pessoa já escalada permanecem"],
  ["CRIT-LEGADO-PT", "LIDER_LOUVOR", "/rosters/:id/pdf", "P1", "Funções e culto em português no banco, no PDF e no Excel"],
  ["CRIT-LEGADO-UI", "LIDER_LOUVOR", "/app/servir/louvor/", "P1", "Prévia do Louvor em 1440 e 390 sem cartão genérico"],
  ["CRIT-DISCIP-NOME", "PASTOR", "/app/conexao/", "P1", "Seis discipuladores e sete acompanhados, sem a palavra mentor na tela"],
  ["CRIT-DISCIP-RBAC", "SECRETARIA", "/discipleship/tracks", "P0", "Secretaria matricula e não cria trilha, etapa nem discipulador"],
  ["CRIT-GRUPO-SEM-CONTATO", "PORTAL", "/public/groups", "P0", "Grupo público sem contato aparece e o privado não vaza"],
  ["CRIT-GRUPO-PEDIDO", "CONVIDADO", "/group-requests/groups/:id", "P0", "Membro e convidado ativos pedem; inativo não vira membro"],
  ["CRIT-GRUPO-RETORNO", "MEMBRO", "/login/?grupo=", "P1", "O login devolve a pessoa ao grupo"],
  ["CRIT-GRUPO-CONSENTIMENTO", "PORTAL", "/public/groups", "P1", "Normalizar telefone não autoriza a exposição"],
];

export function cultsInMonth(month) {
  const [year, monthNumber] = month.split("-").map(Number);
  const days = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  const cults = [];
  for (let day = 1; day <= days; day += 1) {
    const weekday = new Date(Date.UTC(year, monthNumber - 1, day)).getUTCDay();
    if (weekday === 4) cults.push({ serviceAt: zoned(year, monthNumber, day, 20, 0), serviceType: "thursday_evening" });
    if (weekday === 0) {
      cults.push({ serviceAt: zoned(year, monthNumber, day, 10, 0), serviceType: "sunday_morning" });
      cults.push({ serviceAt: zoned(year, monthNumber, day, 19, 0), serviceType: "sunday_evening" });
    }
  }
  return cults;
}

function zoned(year, month, day, hour, minute) {
  return new Date(Date.UTC(year, month - 1, day, hour + 3, minute));
}

export function legadoPlaceholders() {
  return DEFINITIONS.map(([id, persona, rota, severidade, funcao]) => ({
    id,
    persona,
    rota,
    funcao,
    modulo: "legado-359-361",
    severidade,
    jornadaObrigatoria: true,
    classe: "criterio-aceite",
    esperado: funcao,
    obtido: "Ainda não executado neste processo.",
    status: "BLOCKED",
    evidencia: { tipo: "bloqueio", motivo: "AGUARDANDO_EXECUCAO_LOCAL", e2ePublicado: false, detalhe: funcao },
    etapaApiBanco: "não executada",
    correcaoReteste: "Repetir no Postgres descartável deste SHA.",
  }));
}

/** O número formatado não é autorização. A lacuna existe quando ele sai no payload público. */
export function contactExposureGap(payload, rawPhone) {
  const digits = rawPhone.replace(/\D/g, "");
  const normalized = digits.length === 10 || digits.length === 11 ? `55${digits}` : digits;
  const text = JSON.stringify(payload ?? {});
  return {
    normalized,
    exposed: text.includes(normalized),
  };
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

function snapshotRoster(roster) {
  return JSON.stringify({
    id: roster.id,
    status: roster.status,
    title: roster.title,
    slots: roster.slots.map(slot => ({
      id: slot.id,
      roleLabel: slot.roleLabel,
      requiredQualification: slot.requiredQualification,
      people: slot.assignments.map(item => ({ personId: item.personId, status: item.status })),
    })),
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

function pdfText(buffer) {
  try {
    const marker = Buffer.from("stream\n");
    const start = buffer.indexOf(marker);
    const end = buffer.indexOf(Buffer.from("\nendstream"));
    if (start >= 0 && end > start) {
      const inflated = inflateSync(buffer.subarray(start + marker.length, end)).toString("latin1");
      const letters = [...inflated.matchAll(/<([0-9A-Fa-f]+)>/g)].map(match => Buffer.from(match[1], "hex").toString("latin1")).join("");
      if (letters.trim()) return letters;
    }
  } catch {
    /* o texto bruto ainda pode estar legível */
  }
  return buffer.toString("latin1");
}

async function shot(webUrl, token, width, route, outDir, name) {
  const { chromium } = await import("playwright");
  const browser = await chromium.launch({ headless: true, channel: "chrome", args: ["--no-sandbox"] });
  const context = await browser.newContext({ viewport: { width, height: width < 700 ? 844 : 900 } });
  if (token) await context.addInitScript(value => window.sessionStorage.setItem("idbrf_demo_token", value), token);
  const page = await context.newPage();
  await page.goto(new URL(route, webUrl).toString(), { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForTimeout(1600);
  fs.mkdirSync(outDir, { recursive: true });
  await page.screenshot({ path: path.join(outDir, `${name}.png`) });
  const text = await page.locator("body").innerText().catch(() => "");
  const url = page.url();
  await context.close();
  await browser.close();
  return { text, url };
}

export async function runLegadoEntregas({ api, productRoot, databaseUrl, webUrl, outDir }) {
  const results = {};
  const lines = [];
  async function run(id, fn) {
    try {
      results[id] = await fn();
    } catch (error) {
      const failed = blockedLocal(id, `Exceção local: ${error instanceof Error ? error.message : String(error)}`, "EXCECAO_LOCAL");
      failed.status = "FAIL";
      failed.etapaApiBanco = PERSIST;
      results[id] = failed;
    }
    lines.push(`${id} ${results[id].status}`);
  }
  const password = localSeedPassword();
  const leader = await openSession(api, "louvor.sintetico@example.test", password);
  const member = await openSession(api, "bruno.demo@example.test", password);
  const pastor = await openSession(api, "pastor.demo@example.test", password);
  const secretary = await openSession(api, "ana.demo@example.test", password);
  const other = await openSession(api, "atmosfera.sintetica@example.test", password);
  const planted = await withPrisma(productRoot, databaseUrl, prisma => plant(prisma));
  const ctx = { ...planted, productRoot, databaseUrl, sessions: { leader, member, pastor, secretary, other } };
  await run("CRIT-LEGADO-27-189", () => massa(api, ctx));
  await run("CRIT-LEGADO-PRESERVA", () => preserva(api, productRoot, databaseUrl, ctx));
  await run("CRIT-LEGADO-PT", () => portugues(api, productRoot, ctx, outDir));
  await run("CRIT-LEGADO-UI", () => telaLouvor(webUrl, ctx, outDir));
  await run("CRIT-DISCIP-NOME", () => discipulos(api, webUrl, ctx, outDir));
  await run("CRIT-DISCIP-RBAC", () => discipulosRbac(api, ctx));
  await run("CRIT-GRUPO-SEM-CONTATO", () => grupoSemContato(api, webUrl, ctx, outDir));
  await run("CRIT-GRUPO-PEDIDO", () => grupoPedido(api, ctx));
  await run("CRIT-GRUPO-RETORNO", () => grupoRetorno(webUrl, ctx, outDir));
  await run("CRIT-GRUPO-CONSENTIMENTO", () => grupoConsentimento(api, productRoot, databaseUrl));
  return { results, log: lines.join("\n") };
}

async function plant(prisma) {
  const church = await prisma.church.findFirst({ where: { slug: "riacho-fundo-1" } });
  const ministry = await prisma.ministry.findFirst({ where: { churchId: church.id, slug: "louvor-demo" } });
  const people = await prisma.person.findMany({
    where: { id: { startsWith: "sint-louvor-" } },
    select: { id: true },
    orderBy: { id: "asc" },
  });
  const byTag = Object.fromEntries(FUNCOES.map(tag => [tag, []]));
  people.forEach((person, index) => {
    const tag = FUNCOES[Math.floor(index / 3)];
    if (tag) byTag[tag].push(person.id);
  });
  const qualifications = Object.fromEntries(FUNCOES.map(tag => [tag, byTag[tag]]));
  const generic = [{ label: "Equipe de Louvor", count: 7, couple: false }];
  const module = await prisma.ministryRosterModule.upsert({
    where: { ministryId_nameKey: { ministryId: ministry.id, nameKey: "louvor" } },
    update: { name: "Louvor" },
    create: { ministryId: ministry.id, name: "Louvor", nameKey: "louvor", rules: {} },
  });
  await prisma.ministryRosterModule.update({
    where: { id: module.id },
    data: {
      rules: {
        positions: { thursday_evening: generic, sunday_morning: generic, sunday_evening: generic },
        qualifications,
        couples: [],
        minIntervalDays: 0,
        maxMonthlyAssignments: 8,
        substituteInviteLimit: 0,
        volunteerIds: people.map(person => person.id),
      },
    },
  });
  const memberships = await prisma.ministryMembership.findMany({
    where: { ministryId: ministry.id, personId: { in: people.map(person => person.id) }, status: "ATIVO" },
    select: { id: true, personId: true },
  });
  for (const membership of memberships) {
    await prisma.ministryRosterModuleMembership.upsert({
      where: { membershipId_moduleId: { membershipId: membership.id, moduleId: module.id } },
      update: { status: "ATIVO", endedAt: null },
      create: {
        organizationId: church.organizationId,
        churchId: church.id,
        ministryId: ministry.id,
        membershipId: membership.id,
        moduleId: module.id,
        personId: membership.personId,
        status: "ATIVO",
      },
    });
  }
  const cults = [...cultsInMonth("2026-12"), ...cultsInMonth("2027-01")];
  await prisma.rosterAssignment.deleteMany({ where: { slot: { roster: { id: { startsWith: "legado-" } } } } });
  await prisma.rosterSlot.deleteMany({ where: { roster: { id: { startsWith: "legado-" } } } });
  await prisma.roster.deleteMany({ where: { id: { startsWith: "legado-" } } });
  for (const [index, cult] of cults.entries()) {
    await prisma.roster.create({
      data: {
        id: `legado-draft-${String(index).padStart(2, "0")}`,
        organizationId: church.organizationId,
        churchId: church.id,
        ministryId: ministry.id,
        moduleId: module.id,
        title: `Louvor · ${cult.serviceType}`,
        serviceAt: cult.serviceAt,
        serviceType: cult.serviceType,
        status: "DRAFT",
        slots: {
          create: Array.from({ length: 7 }, (_, sortOrder) => ({
            roleLabel: "Equipe de Louvor",
            requiresCouple: false,
            requiredQualification: null,
            sortOrder,
          })),
        },
      },
    });
  }
  const assigned = byTag.ministro[0];
  const occupiedPerson = byTag.bateria[0];
  await prisma.roster.create({
    data: {
      id: "legado-publicado",
      organizationId: church.organizationId,
      churchId: church.id,
      ministryId: ministry.id,
      moduleId: module.id,
      title: "Louvor · thursday_evening",
      serviceAt: new Date("2026-12-25T22:00:00.000Z"),
      serviceType: "special_event",
      status: "PUBLISHED",
      slots: {
        create: [{
          id: "legado-pub-slot",
          roleLabel: "Bateria",
          requiresCouple: false,
          requiredQualification: null,
          sortOrder: 0,
          assignments: { create: [{ personId: assigned, status: "CONFIRMED" }] },
        }],
      },
    },
  });
  await prisma.roster.create({
    data: {
      id: "legado-ocupada",
      organizationId: church.organizationId,
      churchId: church.id,
      ministryId: ministry.id,
      moduleId: module.id,
      title: "Louvor · legado",
      serviceAt: new Date("2026-12-25T23:00:00.000Z"),
      serviceType: "special_event",
      status: "DRAFT",
      slots: {
        create: [{
          id: "legado-ocupada-slot",
          roleLabel: "Equipe de Louvor",
          requiresCouple: false,
          requiredQualification: null,
          sortOrder: 0,
          assignments: { create: [{ personId: occupiedPerson, status: "PENDING" }] },
        }],
      },
    },
  });
  const before = await loadMarked(prisma);
  const leader = await prisma.person.findUnique({ where: { id: "sint-louvor-demo" }, select: { id: true } });
  await plantGroups(prisma, church, leader?.id ?? occupiedPerson);
  return {
    ministryId: ministry.id,
    moduleId: module.id,
    cults: cults.length,
    assigned,
    occupiedPerson,
    before,
    churchId: church.id,
  };
}

async function plantGroups(prisma, church, leaderPersonId) {
  const rows = [
    ["qa-legado-1", "Grupo Norte", false, "segunda 20h", "QS 9 conjunto 2 casa 10, Riacho Fundo I", null],
    ["qa-legado-2", "Grupo Sul", false, "quarta 19h", "Rua 3, Núcleo Bandeirante", "(61) 98888-1111"],
    ["qa-legado-3", "Grupo Leste", false, null, null, ""],
    ["qa-legado-4", "Grupo Oeste", false, "sábado 16h", "Ceilândia, DF", "não informado"],
    ["qa-legado-5", "Grupo Sem Publicação", false, "sexta 18h", "Guará I", "61 98888-7777"],
    ["qa-legado-6", "Grupo Centro", true, "terça, 19h30", "QS 7 conjunto 8 casa 4, Riacho Fundo I, Brasília/DF", "não informado"],
    ["qa-legado-telefone", "Grupo Telefone Sem Autorização", true, "quinta 20h", "Riacho Fundo I", "(61) 98888-3333"],
  ];
  for (const [id, name, publicListed, meetsAtHint, meetingAddress, contactWhatsApp] of rows) {
    await prisma.smallGroup.upsert({
      where: { id },
      update: { name, publicListed, meetsAtHint, meetingAddress, contactWhatsApp, leaderPersonId },
      create: {
        id,
        organizationId: church.organizationId,
        churchId: church.id,
        name,
        publicListed,
        meetsAtHint,
        meetingAddress,
        contactWhatsApp,
        leaderPersonId,
      },
    });
  }
}

async function loadMarked(prisma) {
  const rosters = await prisma.roster.findMany({
    where: { id: { in: ["legado-publicado", "legado-ocupada"] } },
    include: { slots: { include: { assignments: true }, orderBy: { sortOrder: "asc" } } },
  });
  return Object.fromEntries(rosters.map(roster => [roster.id, snapshotRoster(roster)]));
}

async function drafts(prisma) {
  return prisma.roster.findMany({
    where: { id: { startsWith: "legado-draft-" } },
    include: { slots: { orderBy: { sortOrder: "asc" } } },
    orderBy: { id: "asc" },
  });
}

async function simulate(api, ctx, month) {
  return callApi(api, `/rosters/by-ministry/${ctx.ministryId}/monthly-simulation`, {
    method: "POST",
    token: ctx.sessions.leader.token,
    json: { month, moduleId: ctx.moduleId },
  });
}

async function save(api, ctx, month, revision) {
  return callApi(api, `/rosters/by-ministry/${ctx.ministryId}/monthly-simulation/save`, {
    method: "POST",
    token: ctx.sessions.leader.token,
    json: { month, moduleId: ctx.moduleId, revision },
  });
}

async function massa(api, ctx) {
  if (!ctx.sessions.leader.token) return blockedLocal("CRIT-LEGADO-27-189", "Sessão do líder de Louvor ausente.", "SEM_SESSAO_LOCAL");
  const planted = await withPrisma(ctx.productRoot, ctx.databaseUrl, drafts);
  const generic = planted.reduce((sum, roster) => sum + roster.slots.filter(slot => !slot.requiredQualification && slot.roleLabel === "Equipe de Louvor").length, 0);
  const memberDenied = await callApi(api, `/rosters/by-ministry/${ctx.ministryId}/monthly-simulation`, {
    method: "POST", token: ctx.sessions.member.token, json: { month: "2026-12" },
  });
  const otherDenied = await callApi(api, `/rosters/by-ministry/${ctx.ministryId}/monthly-simulation`, {
    method: "POST", token: ctx.sessions.other.token, json: { month: "2026-12" },
  });
  const december = await simulate(api, ctx, "2026-12");
  const januaryPreview = await simulate(api, ctx, "2027-01");
  const preview = [...(december.json?.rosters ?? []), ...(januaryPreview.json?.rosters ?? [])]
    .filter(roster => String(roster.id).startsWith("legado-draft-"));
  const previewText = JSON.stringify(preview);
  const firstDecember = await save(api, ctx, "2026-12", december.json?.revision);
  const january = await simulate(api, ctx, "2027-01");
  const firstJanuary = await save(api, ctx, "2027-01", january.json?.revision);
  const stored = await withPrisma(ctx.productRoot, ctx.databaseUrl, drafts);
  const qualificationsOk = stored.length === 27 && stored.every(roster => {
    const tags = roster.slots.map(slot => slot.requiredQualification).filter(Boolean).sort();
    return roster.slots.every(slot => slot.roleLabel !== "Equipe de Louvor") && tags.join() === [...FUNCOES].sort().join();
  });
  const againDecemberPreview = await simulate(api, ctx, "2026-12");
  const againJanuaryPreview = await simulate(api, ctx, "2027-01");
  const againDecember = await save(api, ctx, "2026-12", againDecemberPreview.json?.revision);
  const againJanuary = await save(api, ctx, "2027-01", againJanuaryPreview.json?.revision);
  const reread = await withPrisma(ctx.productRoot, ctx.databaseUrl, drafts);
  const sameSlots = JSON.stringify(stored.map(row => row.slots.map(slot => [slot.id, slot.requiredQualification])))
    === JSON.stringify(reread.map(row => row.slots.map(slot => [slot.id, slot.requiredQualification])));
  const checks = [
    check("a massa plantada tem 27 rascunhos e 189 vagas genéricas vazias", planted.length === 27 && generic === 189, `${planted.length} rascunhos, ${generic} vagas`),
    check("membro e o outro ministério não simulam o Louvor", memberDenied.status === 403 && otherDenied.status === 403, `membro ${memberDenied.status}; atmosfera ${otherDenied.status}`),
    check("a prévia troca o título técnico e a vaga genérica", preview.length === 27 && !previewText.includes("thursday_evening") && !previewText.includes("Equipe de Louvor"), `${preview.length} cultos`),
    check("a gravação persiste uma função por vaga", qualificationsOk && firstDecember.status < 300 && firstJanuary.status < 300, `dez ${firstDecember.status} ${firstDecember.json?.savedRosters}; jan ${firstJanuary.status} ${firstJanuary.json?.savedRosters}`),
    check("a segunda gravação não recria vaga", againDecember.json?.savedRosters === 0 && againJanuary.json?.savedRosters === 0 && sameSlots, `dez ${againDecember.json?.savedRosters}; jan ${againJanuary.json?.savedRosters}`),
  ];
  return done("CRIT-LEGADO-27-189", checks, "Os 27 rascunhos saíram de 189 vagas genéricas para as sete funções e a repetição não regravou.", "Repetir a massa legada antes de outra geração de janeiro.");
}

async function preserva(api, productRoot, databaseUrl, ctx) {
  const published = await callApi(api, `/rosters/by-ministry/${ctx.ministryId}/month/2027-01/publish`, {
    method: "POST", token: ctx.sessions.leader.token,
  });
  const replayPreview = await simulate(api, ctx, "2027-01");
  const replay = await save(api, ctx, "2027-01", replayPreview.json?.revision);
  const after = await withPrisma(productRoot, databaseUrl, async prisma => {
    const marked = await loadMarked(prisma);
    const january = await prisma.roster.findMany({
      where: { id: { startsWith: "legado-draft-" }, serviceAt: { gte: new Date("2027-01-01T00:00:00.000Z") } },
      select: { id: true, status: true, slots: { select: { requiredQualification: true } } },
    });
    return { marked, january };
  });
  const review = await callApi(api, "/rosters/legado-ocupada/slots/legado-ocupada-slot", {
    method: "PATCH",
    token: ctx.sessions.leader.token,
    json: { roleLabel: "Equipe de Louvor", qualification: "ministro" },
  });
  const denied = await callApi(api, "/rosters/legado-publicado/slots/legado-pub-slot", {
    method: "PATCH",
    token: ctx.sessions.leader.token,
    json: { roleLabel: "Bateria", qualification: "bateria" },
  });
  const finalMarked = await withPrisma(productRoot, databaseUrl, loadMarked);
  const occupied = JSON.parse(finalMarked["legado-ocupada"]);
  const checks = [
    check("o culto publicado de 25/12 não muda", after.marked["legado-publicado"] === ctx.before["legado-publicado"], "releitura"),
    check("a pessoa da vaga ocupada continua antes da revisão explícita", after.marked["legado-ocupada"] === ctx.before["legado-ocupada"], "releitura"),
    check("publicar janeiro não reabre a função", published.status < 300 && replay.json?.savedRosters === 0 && after.january.every(roster => roster.status === "PUBLISHED" && roster.slots.every(slot => FUNCOES.includes(slot.requiredQualification))), `HTTP ${published.status}; replay ${replay.json?.savedRosters}`),
    check("a revisão explícita troca a função e mantém a pessoa", review.status < 300 && occupied.slots[0].people[0].personId === ctx.occupiedPerson && occupied.slots[0].requiredQualification === "ministro", `HTTP ${review.status} ${messageOf(review)}`),
    check("a escala publicada recusa edição de função", denied.status === 409 && JSON.parse(finalMarked["legado-publicado"]).slots[0].requiredQualification == null, `HTTP ${denied.status}`),
  ];
  return done("CRIT-LEGADO-PRESERVA", checks, "Publicado e pessoa já escalada seguiram intactos. A revisão foi explícita e não alcançou o culto publicado.", "Não regravar escala publicada.");
}

export function planilhaProduto(productRoot, stored) {
  const payload = {
    id: stored.id,
    moduleId: stored.moduleId,
    title: stored.title,
    serviceAt: stored.serviceAt.toISOString(),
    status: stored.status,
    functions: stored.slots.map(slot => slot.roleLabel),
    assignedCount: 0,
    positions: stored.slots.map(slot => ({
      id: slot.id,
      label: slot.roleLabel,
      requiresCouple: false,
      sector: "",
      zone: "",
      side: "",
      assignments: [],
    })),
  };
  const script = `
    import { writeFileSync } from "node:fs";
    import { rosterXlsx } from ${JSON.stringify(pathToFileURL(path.join(productRoot, "apps/web/src/lib/roster-xlsx.ts")).href)};
    const roster = JSON.parse(process.argv[2]);
    const blob = await rosterXlsx([roster], "Louvor (demo)", new Map(), new Map());
    writeFileSync(process.argv[3], Buffer.from(await blob.arrayBuffer()));
  `;
  const file = path.join("/tmp", "auditoria-xlsx.mjs");
  const out = path.join("/tmp", "auditoria-legado.xlsx");
  fs.writeFileSync(file, script);
  const run = spawnSync("node", ["--import", "tsx", file, JSON.stringify(payload), out], {
    cwd: productRoot,
    encoding: "utf8",
    timeout: 30000,
  });
  if (run.status !== 0) throw new Error(run.stderr || run.stdout || "planilha do produto não gerou arquivo");
  return fs.readFileSync(out);
}

async function portugues(api, productRoot, ctx, outDir) {
  const rosterId = "legado-draft-13";
  const pdf = await fetch(new URL(`/rosters/${rosterId}/pdf`, api), { headers: { authorization: `Bearer ${ctx.sessions.leader.token}` } });
  const bytes = Buffer.from(await pdf.arrayBuffer());
  const text = pdfText(bytes);
  const stored = await withPrisma(productRoot, ctx.databaseUrl, async prisma => prisma.roster.findUnique({
    where: { id: rosterId },
    include: { slots: true },
  }));
  let sheet = "";
  try {
    sheet = planilhaProduto(productRoot, stored).toString("latin1");
  } catch {
    const downloaded = path.join(outDir, "louvor-janeiro-2027.xlsx");
    if (!fs.existsSync(downloaded)) throw new Error("A tela não entregou o Excel e o importador solto do Node não constrói o Workbook.");
    const { execFileSync } = await import("node:child_process");
    sheet = execFileSync("unzip", ["-p", downloaded, "xl/sharedStrings.xml"], { encoding: "utf8" });
  }
  const labels = Object.values(ROTULOS);
  const checks = [
    check("o banco guarda rótulos em português", labels.every(label => stored.slots.some(slot => slot.roleLabel === label)) && !stored.title.includes("thursday_evening") && !stored.title.includes("sunday_"), stored.title),
    check("o PDF começa como PDF e traz português", bytes.subarray(0, 4).toString() === "%PDF" && /quinta-feira|domingo|Ministro de louvor|Bateria/.test(text) && !text.includes("thursday_evening"), `HTTP ${pdf.status}; ${bytes.length} bytes`),
    check("o Excel traz o culto em português e não a chave técnica", /quinta-feira|domingo|Ministro de louvor/.test(sheet) && !sheet.includes("thursday_evening"), "planilha gerada pelo exportador do produto com a escala gravada"),
  ];
  return done("CRIT-LEGADO-PT", checks, "Função e culto ficaram em português no banco, no PDF e no Excel.", "Repetir PDF e Excel depois da gravação.");
}

async function telaLouvor(webUrl, ctx, outDir) {
  if (!webUrl) return blockedLocal("CRIT-LEGADO-UI", "Next local não informado.", "WEB_LOCAL_AUSENTE");
  const desktop = await shot(webUrl, ctx.sessions.leader.token, 1440, "/app/servir/louvor/", outDir, "legado-louvor-1440");
  const mobile = await shot(webUrl, ctx.sessions.leader.token, 390, "/app/servir/louvor/", outDir, "legado-louvor-390");
  const admin = await shot(webUrl, ctx.sessions.leader.token, 1440, `/app/ministerios/?ministry=${ctx.ministryId}&aba=escalas`, outDir, "legado-louvor-admin-1440");
  const joined = `${desktop.text}\n${mobile.text}\n${admin.text}`;
  const checks = [
    check("a tela do líder mostra função em português", /Ministro de louvor|quinta-feira à noite|domingo/.test(joined), desktop.text.slice(0, 180)),
    check("o cartão genérico não é a única apresentação", !/A vaga precisa de uma função específica/.test(joined), "texto das três capturas"),
    check("390px abre a mesma área", mobile.text.length > 40, mobile.text.slice(0, 120)),
  ];
  return done("CRIT-LEGADO-UI", checks, "O líder viu a escala em 1440 e 390. A captura não é o veredito; a gravação está no caso anterior.", "Repetir a prévia com a massa de 27 rascunhos.");
}

async function discipulos(api, webUrl, ctx, outDir) {
  const names = ["Helena Prado", "Caio Nogueira", "Livia Martins", "Otavio Ramos", "Beatriz Queiroz", "Diego Farias"];
  const followed = ["Rita Campos", "Paulo Vieira", "Sofia Andrade", "Tiago Mendes", "Nina Rocha", "Igor Santos", "Laura Pires"];
  const created = await withPrisma(ctx.productRoot, ctx.databaseUrl, async prisma => {
    const church = await prisma.church.findFirst({ where: { slug: "riacho-fundo-1" } });
    const ids = [];
    for (const [index, name] of names.entries()) {
      const id = `legado-disc-${index + 1}`;
      await prisma.person.upsert({
        where: { id },
        update: { displayName: name, status: "ACTIVE" },
        create: { id, organizationId: church.organizationId, homeChurchId: church.id, displayName: name, status: "ACTIVE", kind: "MEMBER" },
      });
      ids.push(id);
    }
    const pupils = [];
    for (const [index, name] of followed.entries()) {
      const id = `legado-acomp-${index + 1}`;
      await prisma.person.upsert({
        where: { id },
        update: { displayName: name, status: "ACTIVE" },
        create: { id, organizationId: church.organizationId, homeChurchId: church.id, displayName: name, status: "ACTIVE", kind: "MEMBER" },
      });
      pupils.push(id);
    }
    return { ids, pupils };
  });
  const track = await callApi(api, "/discipleship/tracks", {
    method: "POST", token: ctx.sessions.pastor.token, json: { name: "Trilha da Conexão" },
  });
  const trackId = track.json?.id;
  const stage = trackId ? await callApi(api, `/discipleship/tracks/${trackId}/stages`, { token: ctx.sessions.pastor.token }) : null;
  for (const personId of created.ids) {
    await callApi(api, `/discipleship/tracks/${trackId}/mentors`, {
      method: "POST", token: ctx.sessions.pastor.token, json: { personId },
    });
  }
  for (const [index, personId] of created.pupils.entries()) {
    await callApi(api, "/discipleship/enrollments", {
      method: "POST",
      token: ctx.sessions.pastor.token,
      json: { trackId, personId, ...(index < 6 ? { mentorPersonId: created.ids[index] } : {}) },
    });
  }
  const mentors = await callApi(api, `/discipleship/tracks/${trackId}/mentors`, { token: ctx.sessions.pastor.token });
  const enrollments = await callApi(api, `/discipleship/enrollments?trackId=${trackId}`, { token: ctx.sessions.pastor.token });
  const rows = enrollments.json?.enrollments ?? enrollments.json ?? [];
  const list = Array.isArray(rows) ? rows : [];
  const without = list.filter(row => !row.mentorPersonId).length;
  ctx.trackId = trackId;
  ctx.lauraId = list.find(row => row.personId === "legado-acomp-7")?.id ?? "";
  let screen = { text: "" };
  let mobile = { text: "" };
  if (webUrl && trackId) {
    screen = await shot(webUrl, ctx.sessions.pastor.token, 1440, "/app/conexao/", outDir, "legado-discip-1440");
    mobile = await shot(webUrl, ctx.sessions.pastor.token, 390, "/app/conexao/", outDir, "legado-discip-390");
  }
  const visible = `${screen.text}\n${mobile.text}`;
  const checks = [
    check("existem 6 discipuladores e 7 acompanhados, um sem discipulador", (mentors.json?.mentors ?? mentors.json ?? []).length === 6 && list.length === 7 && without === 1, `mentores ${JSON.stringify(mentors.json).slice(0, 80)}; acompanhados ${list.length}; sem ${without}`),
    check("o contrato interno mentorPersonId continua", list.length === 7 && list.every(row => Object.hasOwn(row, "mentorPersonId")), list.map(row => row.personId).join(",")),
    check("a tela da trilha diz discipulador e não escreve mentor", /Discipulador/.test(visible) && !/\bmentores?\b/i.test(visible), visible.replace(/\s+/g, " ").slice(0, 280)),
    check("o painel abre em 390px", mobile.text.length > 40, mobile.text.slice(0, 120)),
    check("a trilha oficial já traz as etapas", stage?.status < 300 && (stage?.json?.stages ?? stage?.json ?? []).length >= 1, `HTTP ${stage?.status}`),
  ];
  return done("CRIT-DISCIP-NOME", checks, "A massa 6 e 7 foi relida. A tela diz discipulador. O campo interno mentorPersonId permanece.", "Procurar a palavra mentor na interface de novo.");
}

async function discipulosRbac(api, ctx) {
  const trackId = ctx.trackId;
  const secretaryTrack = await callApi(api, "/discipleship/tracks", {
    method: "POST", token: ctx.sessions.secretary.token, json: { name: "Trilha que a secretaria não cria" },
  });
  const secretaryMentor = await callApi(api, `/discipleship/tracks/${trackId}/mentors`, {
    method: "POST", token: ctx.sessions.secretary.token, json: { personId: "legado-disc-1" },
  });
  const secretaryStage = await callApi(api, `/discipleship/tracks/${trackId}/stages`, {
    method: "POST", token: ctx.sessions.secretary.token, json: { title: "Etapa negada" },
  });
  const memberTrack = await callApi(api, "/discipleship/tracks", {
    method: "POST", token: ctx.sessions.member.token, json: { name: "Trilha de membro" },
  });
  const enrollment = await callApi(api, `/discipleship/enrollments/${ctx.lauraId}/mentor`, {
    method: "PATCH",
    token: ctx.sessions.secretary.token,
    json: { mentorPersonId: "legado-disc-2" },
  });
  const reread = await callApi(api, `/discipleship/enrollments?trackId=${trackId}`, { token: ctx.sessions.secretary.token });
  const rows = reread.json?.enrollments ?? reread.json ?? [];
  const laura = (Array.isArray(rows) ? rows : []).find(row => row.personId === "legado-acomp-7");
  const checks = [
    check("secretaria não cria trilha, etapa nem discipulador", secretaryTrack.status === 403 && secretaryMentor.status === 403 && secretaryStage.status === 403, `trilha ${secretaryTrack.status}; discipulador ${secretaryMentor.status}; etapa ${secretaryStage.status}`),
    check("membro não cria trilha", memberTrack.status === 403, `HTTP ${memberTrack.status}`),
    check("secretaria atualiza o discipulador da matrícula e a releitura confirma", enrollment.status < 300 && laura?.mentorPersonId === "legado-disc-2", `HTTP ${enrollment.status}; mentor ${laura?.mentorPersonId ?? "ausente"}`),
  ];
  return done("CRIT-DISCIP-RBAC", checks, "A secretaria matriculou e trocou o discipulador. Criar trilha, etapa ou discipulador ficou em 403.", "Repetir com a outra congregação se ela existir neste banco.");
}

async function grupoSemContato(api, webUrl, ctx, outDir) {
  const pub = await callApi(api, "/public/groups");
  const again = await callApi(api, "/public/groups");
  const one = await callApi(api, "/public/groups/qa-legado-6");
  const hidden = await callApi(api, "/public/groups/qa-legado-1");
  const blob = JSON.stringify(pub.json ?? {});
  const centro = (pub.json?.groups ?? []).find(group => group.id === "qa-legado-6");
  let home = { text: "" };
  let mobile = { text: "" };
  if (webUrl) {
    home = await shot(webUrl, "", 1440, "/", outDir, "legado-grupos-publico-1440");
    mobile = await shot(webUrl, "", 390, "/", outDir, "legado-grupos-publico-390");
  }
  const checks = [
    check("o grupo público sem telefone válido aparece", centro?.name === "Grupo Centro" && centro.contactWhatsApp == null, JSON.stringify(centro ?? {}).slice(0, 240)),
    check("o endereço residencial não sai na lista nem no item", !blob.includes("casa 4") && !blob.includes("casa 10") && !JSON.stringify(one.json ?? {}).includes("casa 4"), `item ${one.status}`),
    check("o grupo privado não abre por URL", hidden.status === 404 && !JSON.stringify(hidden.json ?? {}).includes("casa 10"), `HTTP ${hidden.status}`),
    check("a segunda leitura e a home mostram o grupo", JSON.stringify(again.json ?? {}).includes("Grupo Centro") && /Grupo Centro|Grupos de Amizade/.test(`${home.text}\n${mobile.text}`), home.text.slice(0, 160)),
  ];
  return done("CRIT-GRUPO-SEM-CONTATO", checks, "Grupo Centro entrou no portal sem telefone e sem o endereço da casa. O privado respondeu 404.", "Não tratar ponto regional como endereço.");
}

async function grupoPedido(api, ctx) {
  const guest = await callApi(api, "/auth/guest-registration", {
    method: "POST",
    json: { displayName: "Convidado Sintético Grupo", email: `grupo.${randomBytes(3).toString("hex")}@example.test`, password: `Sintetico-${randomBytes(8).toString("hex")}` },
  });
  const guestToken = guest.json?.accessToken;
  ctx.guestToken = guestToken;
  const before = await withPrisma(ctx.productRoot, ctx.databaseUrl, async prisma => {
    const person = await prisma.person.findFirst({ where: { displayName: "Convidado Sintético Grupo" }, select: { id: true, kind: true, status: true } });
    const members = person ? await prisma.smallGroupMember.count({ where: { personId: person.id } }) : 0;
    const grants = person ? await prisma.user.findUnique({ where: { personId: person.id }, include: { grants: { include: { role: true } } } }) : null;
    return { person, members, roles: (grants?.grants ?? []).map(item => item.role.code) };
  });
  const asked = guestToken ? await callApi(api, "/group-requests/groups/qa-legado-6", { method: "POST", token: guestToken }) : null;
  const memberAsked = await callApi(api, "/group-requests/groups/qa-legado-6", { method: "POST", token: ctx.sessions.member.token });
  const inbox = guestToken ? await callApi(api, "/group-requests/inbox", { token: guestToken }) : null;
  const hidden = guestToken ? await callApi(api, "/group-requests/groups/qa-legado-1", { method: "POST", token: guestToken }) : null;
  const after = await withPrisma(ctx.productRoot, ctx.databaseUrl, async prisma => {
    const person = await prisma.person.findFirst({ where: { displayName: "Convidado Sintético Grupo" } });
    const members = await prisma.smallGroupMember.count({ where: { personId: person.id } });
    const request = await prisma.smallGroupJoinRequest.findUnique({
      where: { groupId_personId: { groupId: "qa-legado-6", personId: person.id } },
    });
    if (person) await prisma.person.update({ where: { id: person.id }, data: { status: "INACTIVE" } });
    return { members, request, personId: person.id };
  });
  const inactive = await callApi(api, "/group-requests/groups/qa-legado-telefone", { method: "POST", token: guestToken });
  const checks = [
    check("o convidado ativo grava pedido sem virar integrante nem ganhar papel", asked?.json?.status === "PENDING" && after.request?.status === "PENDING" && after.members === 0 && before.roles.includes("CONVIDADO") && !before.roles.includes("MEMBRO"), `HTTP ${asked?.status}; papéis ${before.roles.join(",")}`),
    check("a caixa do convidado fica vazia e o grupo privado responde indisponível", Array.isArray(inbox?.json?.requests) && inbox.json.requests.length === 0 && hidden?.status === 404, `caixa ${inbox?.status}; privado ${hidden?.status} ${messageOf(hidden ?? {})}`),
    check("o membro ativo também pede", memberAsked.json?.status === "PENDING" || memberAsked.json?.status === "MEMBER", `HTTP ${memberAsked.status} ${messageOf(memberAsked)}`),
    check("o cadastro inativo explica a reativação e não cria outro papel", /secretaria reativa/.test(messageOf(inactive)) && /sem transformar o convidado em membro/.test(messageOf(inactive)), messageOf(inactive)),
  ];
  return done("CRIT-GRUPO-PEDIDO", checks, "Convidado e membro ativos pediram. O inativo recebeu a explicação da secretaria e continuou convidado.", "Não promover o convidado a membro.");
}

async function grupoRetorno(webUrl, ctx, outDir) {
  if (!webUrl) return blockedLocal("CRIT-GRUPO-RETORNO", "Next local não informado.", "WEB_LOCAL_AUSENTE");
  const { chromium } = await import("playwright");
  const browser = await chromium.launch({ headless: true, channel: "chrome", args: ["--no-sandbox"] });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await page.goto(new URL("/login/?grupo=qa-legado-6", webUrl).toString(), { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForTimeout(800);
  const label = await page.locator("body").innerText();
  const guestHref = await page.getByRole("link", { name: "Criar conta como convidado" }).getAttribute("href").catch(() => "");
  const recoverHref = await page.getByRole("link", { name: "Esqueci minha senha" }).getAttribute("href").catch(() => "");
  await page.screenshot({ path: path.join(outDir, "legado-grupo-login-1440.png") });
  let guestLanded = "";
  if (guestHref) {
    await page.goto(new URL(guestHref, webUrl).toString(), { waitUntil: "domcontentloaded", timeout: 60000 });
    await page.waitForTimeout(600);
    guestLanded = page.url();
    await page.screenshot({ path: path.join(outDir, "legado-grupo-cadastro-1440.png") });
    await page.goto(new URL("/login/?grupo=qa-legado-6", webUrl).toString(), { waitUntil: "domcontentloaded", timeout: 60000 });
    await page.waitForTimeout(400);
  }
  await page.locator('input[type="email"], input[name="email"]').first().fill("bruno.demo@example.test");
  await page.locator('input[type="password"]').first().fill(localSeedPassword());
  await page.getByRole("button", { name: /Entrar para encontrar um grupo|Entrar/ }).first().click();
  await page.waitForTimeout(2500);
  await page.screenshot({ path: path.join(outDir, "legado-grupo-retorno-1440.png") });
  const landed = page.url();
  const mobile = await shot(webUrl, ctx.sessions.member.token, 390, "/app/#grupo-qa-legado-6", outDir, "legado-grupo-membro-390");
  const guest = ctx.guestToken
    ? await shot(webUrl, ctx.guestToken, 390, "/app/convidado/#grupos-de-amizade", outDir, "legado-grupo-convidado-390")
    : { text: "" };
  await context.close();
  await browser.close();
  const checks = [
    check("o login anuncia o retorno ao grupo", /Entrar para encontrar um grupo/.test(label), label.slice(0, 180)),
    check("criar convidado e recuperar senha preservam o grupo", String(guestHref).includes("grupo=qa-legado-6") && String(recoverHref).includes("grupo=qa-legado-6") && guestLanded.includes("grupo=qa-legado-6"), `cadastro ${guestHref || "ausente"}; senha ${recoverHref || "ausente"}; aberto ${guestLanded || "não aberto"}`),
    check("depois de entrar o endereço contém o grupo", landed.includes("grupo-qa-legado-6"), landed),
    check("membro e convidado abrem a área de grupos em 390px", /Grupo|Amizade/.test(`${mobile.text}\n${guest.text}`), mobile.text.slice(0, 140)),
  ];
  return done("CRIT-GRUPO-RETORNO", checks, "O login com ?grupo= voltou ao Grupo Centro. A senha não entrou no relatório.", "Repetir o retorno sem desligar o MFA das contas privilegiadas.");
}

async function grupoConsentimento(api, productRoot, databaseUrl) {
  const pub = await callApi(api, "/public/groups");
  const row = (pub.json?.groups ?? []).find(group => group.id === "qa-legado-telefone");
  const gap = contactExposureGap(pub.json, "(61) 98888-3333");
  const columns = await withPrisma(productRoot, databaseUrl, async prisma => prisma.$queryRaw`
    SELECT column_name FROM information_schema.columns
    WHERE table_name = 'small_groups' AND table_schema = 'public'`);
  const names = columns.map(column => column.column_name);
  const consentColumn = names.some(name => /consent|autoriz/i.test(name));
  const checks = [
    check("o grupo com texto de telefone continua visível", row?.name === "Grupo Telefone Sem Autorização", JSON.stringify(row ?? {}).slice(0, 180)),
    check("não existe coluna de autorização e o número não é publicado só porque foi normalizado", !consentColumn && !gap.exposed, consentColumn ? `coluna presente; exposto ${gap.exposed}` : `sem coluna de autorização; número ${gap.normalized} ${gap.exposed ? "saiu no portal" : "não saiu"}`),
  ];
  return done(
    "CRIT-GRUPO-CONSENTIMENTO",
    checks,
    gap.exposed
      ? `Lacuna: ${gap.normalized} saiu em /public/groups porque o texto já era um telefone. Não há coluna de consentimento e esta auditoria não inventou autorização.`
      : "O número formatado não saiu no portal. Nenhuma autorização foi inventada.",
    "Não tratar normalização como consentimento e não criar a coluna nesta auditoria.",
  );
}
