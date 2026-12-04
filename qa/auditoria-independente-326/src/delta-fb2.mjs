import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { blockedLocal, callApi, check, judge, localSeedPassword, messageOf, openSession } from "./http-local.mjs";

const PERSIST = "API em 127.0.0.1 e Postgres descartável. A releitura do banco confirma a gravação. MFA permaneceu ligado. Nenhum push, e-mail, WhatsApp, geocódigo ou pagamento saiu da máquina.";
const MONTH = "2027-03";
const NOTICE_COUNT = 21;

const DEFINITIONS = [
  ["DELTA-LOUVOR-RASCUNHO", "LIDER_LOUVOR", "/rosters/by-ministry/:id/monthly-simulation/save", "P0", "Salvar o rascunho sem sortear de novo"],
  ["DELTA-LOUVOR-PUBLICAR", "LIDER_LOUVOR", "/rosters/by-ministry/:id/month/:month/publish", "P0", "Publicar é uma ação separada do rascunho"],
  ["DELTA-MODULOS", "SECRETARIA", "/app/secretaria/ e /app/conexao/", "P0", "Secretaria e Conexão sem mistura, em 1440 e 390"],
  ["DELTA-AVISOS-CENTRO", "SECRETARIA", "/notifications", "P0", "21 avisos sintéticos no centro do aplicativo, sem push"],
  ["DELTA-AVISOS-PUBLICADOS", "SECRETARIA", "/notifications", "P1", "Os 21 avisos fictícios do QA publicado"],
  ["DELTA-PUSH-FISICO", "TRANSVERSAL", "Web Push", "P1", "Push real em dispositivo de teste com opt-in"],
  ["DELTA-MP-SANDBOX", "TESOURARIA", "Mercado Pago", "P1", "Sandbox do Mercado Pago, sem cobrança"],
  ["DELTA-EMAIL", "TRANSVERSAL", "e-mail transacional", "P1", "E-mail transacional real, sem disparo"],
];

export function deltaPlaceholders() {
  return DEFINITIONS.map(([id, persona, rota, severidade, funcao]) => ({
    id,
    persona,
    rota,
    funcao,
    modulo: "delta-fb2ab8b3",
    severidade,
    jornadaObrigatoria: true,
    classe: "delta-fb2ab8b3",
    esperado: funcao,
    obtido: "Ainda não executado neste processo.",
    status: "BLOCKED",
    evidencia: { tipo: "bloqueio", motivo: "AGUARDANDO_EXECUCAO_LOCAL", e2ePublicado: false, detalhe: funcao },
    etapaApiBanco: "não executada",
    correcaoReteste: "Executar no SHA fb2ab8b3 com Postgres descartável.",
  }));
}

export function draftSaveContract(source) {
  const start = source.indexOf("export async function persistRosterDraft");
  const end = source.indexOf("const explanations", start);
  const body = start >= 0 && end > start ? source.slice(start, end) : "";
  const saveStart = source.indexOf("async function save()");
  const saveEnd = source.indexOf("async function applyLegacy", saveStart);
  const save = saveStart >= 0 && saveEnd > saveStart ? source.slice(saveStart, saveEnd) : "";
  return {
    callsSave: body.includes("saveRosterMonth") && !body.includes("simulateRosterMonth"),
    redraws: body.includes("simulateRosterMonth") || save.includes("simulateRosterMonth"),
    buttonSavesDraft: save.includes("persistRosterDraft") && save.includes("Salvar rascunho"),
  };
}

export function moduleSeparation(sources) {
  const secretary = sources.secretary ?? "";
  const connection = sources.connection ?? "";
  const journey = sources.journey ?? "";
  const shell = sources.shell ?? "";
  const leaked = ["ConnectionDesk", "Gerenciar trilhas", "Matricular", "Cadastrar discipulador", "Novo grupo"]
    .filter(text => secretary.includes(text));
  return {
    leaked,
    ownRoute: connection.includes('active="conexao"') && !connection.includes('active="secretaria"'),
    anchors: ["id=\"trilha\"", "id=\"grupos\"", "id=\"pedidos\""].every(text => connection.includes(text)),
    renamed: journey.includes("Pendências da caminhada") && !connection.includes("Atenção da secretaria") && !journey.includes("Atenção da secretaria"),
    secretaryMenu: shell.includes("/app/secretaria/pessoas/") && shell.includes("/app/secretaria/aniversariantes/"),
    connectionMenu: shell.includes("Trilha da Conexão") && shell.includes('id: "grupos"'),
  };
}

export function assignedPeople(preview) {
  return (preview?.rosters ?? [])
    .flatMap(roster => (roster.positions ?? roster.slots ?? []).map(position => position.personId).filter(Boolean))
    .sort();
}

export function samePeople(left, right) {
  return left.length > 0 && left.length === right.length && left.every((id, index) => id === right[index]);
}

function done(id, checks, obtido, reteste, arquivos = []) {
  const row = judge(id, checks, {
    obtido,
    etapaApiBanco: PERSIST,
    correcaoReteste: reteste,
    persistencia: true,
  });
  if (arquivos.length) row.evidencia.arquivos = arquivos;
  return row;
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

async function shot(webUrl, token, width, route, outDir, name) {
  const { chromium } = await import("playwright");
  const browser = await chromium.launch({ headless: true, channel: "chrome", args: ["--no-sandbox"] });
  const context = await browser.newContext({ viewport: { width, height: width > 1000 ? 900 : 844 } });
  if (token) await context.addInitScript(value => window.sessionStorage.setItem("idbrf_demo_token", value), token);
  const page = await context.newPage();
  await page.goto(new URL(route, webUrl).toString(), { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForTimeout(1200);
  const file = path.join(outDir, `${name}.png`);
  await page.screenshot({ path: file, fullPage: false });
  const text = await page.locator("body").innerText();
  await context.close();
  await browser.close();
  return { text, file: path.basename(file) };
}

async function louvorDraft(api, productRoot, databaseUrl) {
  const leader = await openSession(api, "louvor.sintetico@example.test", localSeedPassword());
  const member = await openSession(api, "bruno.demo@example.test", localSeedPassword());
  if (!leader.token) {
    return blockedLocal("DELTA-LOUVOR-RASCUNHO", `Líder sintético sem sessão: ${leader.error ?? leader.status}`, "SESSAO_LIDER_AUSENTE");
  }
  const ministry = await withPrisma(productRoot, databaseUrl, prisma => prisma.ministry.findFirst({
    where: { slug: "louvor-demo" },
    select: { id: true },
  }));
  const source = fs.readFileSync(path.join(productRoot, "apps/web/src/lib/monthly-roster-simulation.ts"), "utf8");
  const previewSource = fs.readFileSync(path.join(productRoot, "apps/web/src/components/ministry/MonthlyRosterPreview.tsx"), "utf8");
  const contract = draftSaveContract(`${source}\n${previewSource}`);
  const simulated = await callApi(api, `/rosters/by-ministry/${ministry.id}/monthly-simulation`, {
    method: "POST",
    token: leader.token,
    json: { month: MONTH },
  });
  const before = assignedPeople(simulated.json);
  const revision = simulated.json?.revision;
  const serviceTimes = (simulated.json?.rosters ?? []).map(roster => new Date(roster.serviceAt));
  const saved = revision ? await callApi(api, `/rosters/by-ministry/${ministry.id}/monthly-simulation/save`, {
    method: "POST",
    token: leader.token,
    json: { month: MONTH, revision },
  }) : null;
  const readStored = () => withPrisma(productRoot, databaseUrl, async prisma => {
    const rows = await prisma.roster.findMany({
      where: { ministryId: ministry.id, serviceAt: { in: serviceTimes } },
      include: { slots: { include: { assignments: true } } },
    });
    return {
      statuses: rows.map(row => row.status),
      people: rows.flatMap(row => row.slots.flatMap(slot => slot.assignments
        .filter(item => item.status === "PENDING" || item.status === "CONFIRMED")
        .map(item => item.personId))).sort(),
    };
  });
  const stored = await readStored();
  const again = await callApi(api, `/rosters/by-ministry/${ministry.id}/monthly-simulation/save`, {
    method: "POST",
    token: leader.token,
    json: { month: MONTH, revision },
  });
  const reread = await readStored();
  const denied = member.token
    ? await callApi(api, `/rosters/by-ministry/${ministry.id}/monthly-simulation`, {
      method: "POST",
      token: member.token,
      json: { month: MONTH },
    })
    : { status: 0 };
  const checks = [
    check("a função de gravar o rascunho não chama outro sorteio", contract.callsSave && contract.buttonSavesDraft && !contract.redraws, `salva=${contract.callsSave}; botão=${contract.buttonSavesDraft}; resorteio=${contract.redraws}`),
    check("um único sorteio devolveu revisão e pessoas", simulated.status < 300 && /^[a-f0-9]{64}$/.test(revision ?? "") && before.length > 0, `HTTP ${simulated.status}; pessoas ${before.length}`),
    check("a gravação conserva as mesmas pessoas e deixa o mês em rascunho", saved?.status < 300 && samePeople(before, stored.people) && stored.statuses.length > 0 && stored.statuses.every(status => status === "DRAFT"), `HTTP ${saved?.status}; gravadas ${saved?.json?.savedRosters}; estados ${stored.statuses.join(",") || "nenhum"}`),
    check("repetir a gravação não sorteia nem troca a equipe", again.status < 300 && again.json?.savedRosters === 0 && samePeople(stored.people, reread.people) && reread.statuses.every(status => status === "DRAFT"), `HTTP ${again.status}; gravadas ${again.json?.savedRosters}`),
    check("o membro não sorteia o mês", denied.status === 403, `HTTP ${denied.status}`),
  ];
  return {
    row: done("DELTA-LOUVOR-RASCUNHO", checks, `Março de 2027 ficou em rascunho com ${before.length} atribuições. A segunda gravação não criou escala. A publicação não foi chamada.`, "Repetir sorteio, gravação e releitura sem publicar."),
    ministryId: ministry.id,
    token: leader.token,
    revision,
  };
}

async function louvorPublish(api, ministryId, token, productRoot, databaseUrl) {
  if (!ministryId || !token) return blockedLocal("DELTA-LOUVOR-PUBLICAR", "O rascunho de março não ficou disponível para a publicação separada.", "RASCUNHO_AUSENTE");
  const window = { gte: new Date("2027-02-28T00:00:00.000Z"), lt: new Date("2027-04-02T00:00:00.000Z") };
  const before = await withPrisma(productRoot, databaseUrl, prisma => prisma.roster.count({
    where: { ministryId, status: "DRAFT", serviceAt: window, title: { startsWith: "Louvor" } },
  }));
  const published = await callApi(api, `/rosters/by-ministry/${ministryId}/month/${MONTH}/publish`, { method: "POST", token });
  const after = await withPrisma(productRoot, databaseUrl, async prisma => {
    const rows = await prisma.roster.findMany({
      where: { ministryId, serviceAt: window, title: { startsWith: "Louvor" } },
      select: { status: true, title: true },
    });
    return rows;
  });
  const statuses = after.map(row => row.status);
  const checks = [
    check("havia rascunho antes do comando de publicar", before > 0, `${before}`),
    check("a publicação usa outro endereço e muda o Louvor para publicado", published.status < 300 && statuses.length > 0 && statuses.every(status => status === "PUBLISHED"), `HTTP ${published.status}; publicados ${published.json?.publishedRosters ?? "sem contagem"}; estados ${statuses.join(",")}`),
  ];
  return done("DELTA-LOUVOR-PUBLICAR", checks, "O rascunho permaneceu rascunho até o POST de publicação. São duas operações.", "Publicar de novo só depois de um rascunho novo.");
}

function readSources(productRoot) {
  const read = file => fs.readFileSync(path.join(productRoot, file), "utf8");
  return {
    secretary: ["apps/web/src/app/app/secretaria/page.tsx", "apps/web/src/app/app/secretaria/pessoas/page.tsx", "apps/web/src/app/app/secretaria/admissoes/page.tsx", "apps/web/src/app/app/secretaria/aniversariantes/page.tsx", "apps/web/src/components/HmlPhaseOne.tsx"].map(read).join("\n"),
    connection: read("apps/web/src/components/ConnectionDesk.tsx"),
    journey: read("apps/web/src/components/JourneyOperations.tsx"),
    shell: read("apps/web/src/components/AppShell.tsx"),
  };
}

async function modules(productRoot, webUrl, outDir) {
  const sources = readSources(productRoot);
  const boundary = moduleSeparation(sources);
  if (!webUrl) return blockedLocal("DELTA-MODULOS", "Next local não informado.", "WEB_LOCAL_AUSENTE");
  const session = await openSession("http://127.0.0.1:3001", "ana.demo@example.test", localSeedPassword());
  if (!session.token) return blockedLocal("DELTA-MODULOS", `Secretaria sintética sem sessão: ${session.error ?? session.status}`, "SESSAO_SECRETARIA_AUSENTE");
  const desk = await shot(webUrl, session.token, 1440, "/app/secretaria/", outDir, "delta-secretaria-1440");
  const deskMobile = await shot(webUrl, session.token, 390, "/app/secretaria/", outDir, "delta-secretaria-390");
  const connection = await shot(webUrl, session.token, 1440, "/app/conexao/", outDir, "delta-conexao-1440");
  const connectionMobile = await shot(webUrl, session.token, 390, "/app/conexao/", outDir, "delta-conexao-390");
  const checks = [
    check("o fonte da Secretaria não embute ação da Conexão", boundary.leaked.length === 0 && boundary.secretaryMenu, boundary.leaked.join(", ") || "sem mistura no fonte"),
    check("a Conexão conserva as três âncoras e o nome novo", boundary.ownRoute && boundary.anchors && boundary.renamed && boundary.connectionMenu, `rota própria ${boundary.ownRoute}; âncoras ${boundary.anchors}`),
    check("a tela da Secretaria em 1440 e 390 não mostra trilha nem novo grupo", !/Trilha da Conexão|Novo grupo|Matricular|Atenção da secretaria/.test(`${desk.text}\n${deskMobile.text}`), desk.text.slice(0, 180)),
    check("a tela da Conexão em 1440 e 390 mostra a trilha e não o nome antigo", /Trilha da Conexão/.test(connection.text) && /Trilha da Conexão|Grupos/.test(connectionMobile.text) && !/Atenção da secretaria/.test(`${connection.text}\n${connectionMobile.text}`), connection.text.slice(0, 180)),
  ];
  return done(
    "DELTA-MODULOS",
    checks,
    "Secretaria e Conexão abriram em rotas diferentes, em 1440 e 390. A captura é local, não é o DEV publicado.",
    "Repetir as duas rotas nos dois tamanhos.",
    [desk.file, deskMobile.file, connection.file, connectionMobile.file],
  );
}

async function notices(api, productRoot, databaseUrl, webUrl, outDir) {
  const secretary = await openSession(api, "ana.demo@example.test", localSeedPassword());
  const pastor = await openSession(api, "pastor.demo@example.test", localSeedPassword());
  const member = await openSession(api, "bruno.demo@example.test", localSeedPassword());
  if (!secretary.token || !pastor.token || !member.token) {
    return blockedLocal("DELTA-AVISOS-CENTRO", "Uma das contas sintéticas não abriu sessão local.", "SESSAO_AVISO_AUSENTE");
  }
  const created = await withPrisma(productRoot, databaseUrl, async prisma => {
    const users = await prisma.user.findMany({
      where: { email: { in: ["ana.demo@example.test", "pastor.demo@example.test"] } },
      select: { email: true, personId: true, person: { select: { homeChurchId: true, organizationId: true } } },
    });
    const ana = users.find(item => item.email === "ana.demo@example.test");
    const pastorUser = users.find(item => item.email === "pastor.demo@example.test");
    const kinds = ["birthday", "birthday-care", "event", "confirmation", "notice"];
    const rows = Array.from({ length: NOTICE_COUNT }, (_, index) => ({
      id: `qa-delta-aviso-${String(index + 1).padStart(2, "0")}`,
      organizationId: ana.person.organizationId,
      churchId: ana.person.homeChurchId,
      recipientPersonId: ana.personId,
      kind: kinds[index % kinds.length],
      title: `Aviso fictício local ${String(index + 1).padStart(2, "0")}`,
      body: "Aviso sintético da auditoria. Não enviar push.",
      path: "/app/secretaria/",
    }));
    await prisma.appNotice.deleteMany({ where: { id: { startsWith: "qa-delta-aviso-" } } });
    await prisma.appNotice.createMany({ data: rows });
    await prisma.appNotice.create({
      data: {
        id: "qa-delta-aviso-pastor",
        organizationId: pastorUser.person.organizationId,
        churchId: pastorUser.person.homeChurchId,
        recipientPersonId: pastorUser.personId,
        kind: "birthday",
        title: "Aniversário sintético de outra pessoa",
        body: "O pastor vê só o aviso endereçado a ele.",
        path: "/app/pastoral/aniversariantes/",
      },
    });
    return { ana: ana.personId, pastor: pastorUser.personId };
  });
  const own = await callApi(api, "/notifications", { token: secretary.token });
  const pastoral = await callApi(api, "/notifications", { token: pastor.token });
  const other = await callApi(api, "/notifications", { token: member.token });
  const titles = (own.json?.items ?? []).map(item => item.title);
  const seen = Array.from({ length: NOTICE_COUNT }, (_, index) => `Aviso fictício local ${String(index + 1).padStart(2, "0")}`);
  const stored = await withPrisma(productRoot, databaseUrl, prisma => prisma.appNotice.findMany({
    where: { id: { startsWith: "qa-delta-aviso-" } },
    select: { recipientPersonId: true, sentAt: true, pushReceipts: true, claimedAt: true },
  }));
  let arquivos = [];
  if (webUrl) {
    try {
      const desktop = await openNotices(webUrl, secretary.token, 1440, outDir, "delta-avisos-1440");
      const mobile = await openNotices(webUrl, secretary.token, 390, outDir, "delta-avisos-390");
      arquivos = [desktop.file, mobile.file];
    } catch {
      arquivos = [];
    }
  }
  const checks = [
    check("os 21 avisos sintéticos entram na central da secretaria", own.status === 200 && seen.every(title => titles.includes(title)), `HTTP ${own.status}; visíveis ${seen.filter(title => titles.includes(title)).length} de ${NOTICE_COUNT}`),
    check("o pastor vê o aviso dele e não os 21 da secretaria", pastoral.status === 200 && (pastoral.json?.items ?? []).some(item => item.title === "Aniversário sintético de outra pessoa") && !(pastoral.json?.items ?? []).some(item => String(item.title).startsWith("Aviso fictício local")), `HTTP ${pastoral.status}`),
    check("o membro não recebe essa central", other.status === 200 && !(other.json?.items ?? []).some(item => String(item.title).startsWith("Aviso fictício local") || item.title === "Aniversário sintético de outra pessoa"), `HTTP ${other.status}`),
    check("nenhum desses avisos foi reivindicado ou enviado por push", stored.length === NOTICE_COUNT + 1 && stored.every(row => row.sentAt == null && row.claimedAt == null && row.pushReceipts.length === 0) && stored.filter(row => row.recipientPersonId === created.ana).length === NOTICE_COUNT, `linhas ${stored.length}`),
  ];
  return done("DELTA-AVISOS-CENTRO", checks, "Vinte e um avisos sintéticos ficaram na central local da secretaria. O push não foi configurado e nenhum recibo foi gravado. Estes não são os 21 avisos do QA publicado.", "Não ligar VAPID e não reenviar.", arquivos);
}

async function openNotices(webUrl, token, width, outDir, name) {
  const { chromium } = await import("playwright");
  const browser = await chromium.launch({ headless: true, channel: "chrome", args: ["--no-sandbox"] });
  const context = await browser.newContext({ viewport: { width, height: width > 1000 ? 900 : 844 } });
  await context.addInitScript(value => window.sessionStorage.setItem("idbrf_demo_token", value), token);
  const page = await context.newPage();
  await page.goto(new URL("/app/secretaria/", webUrl).toString(), { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.getByRole("button", { name: /Notificações/ }).click({ timeout: 15000 });
  await page.getByRole("dialog").waitFor({ timeout: 15000 });
  const file = path.join(outDir, `${name}.png`);
  await page.screenshot({ path: file });
  await context.close();
  await browser.close();
  return { file: path.basename(file) };
}

function blockedChannel(id, obtido, motivo) {
  return {
    id,
    status: "BLOCKED",
    obtido,
    etapaApiBanco: "não executada contra serviço externo",
    correcaoReteste: "Provar só com canal autorizado e sem transmitir dado real.",
    evidencia: { tipo: "bloqueio", motivo, e2ePublicado: false, detalhe: obtido },
  };
}

export function externalChannels({ mercadoPagoSource, mailTransport }) {
  const liveRefused = /A cobrança real do Mercado Pago não está habilitada/.test(mercadoPagoSource);
  const defaultsMock = /MERCADO_PAGO_ENV \?\? "mock"/.test(mercadoPagoSource);
  return {
    pagamento: blockedChannel(
      "DELTA-MP-SANDBOX",
      `O código recusa cobrança live e o padrão é mock (${liveRefused && defaultsMock ? "confirmado no fonte" : "texto não encontrado"}). Nenhum token de sandbox foi usado e nenhuma preferência foi enviada ao Mercado Pago.`,
      "SANDBOX_NAO_EXERCITADO",
    ),
    email: blockedChannel(
      "DELTA-EMAIL",
      `Transporte local observado: ${mailTransport || "não informado"}. Nenhum SMTP real foi aberto e nenhuma mensagem saiu desta máquina.`,
      "EMAIL_REAL_NAO_DISPARADO",
    ),
    push: blockedChannel(
      "DELTA-PUSH-FISICO",
      "Não há dispositivo de teste com opt-in nesta execução. Nenhum Web Push foi enviado. A central local não substitui o push físico.",
      "SEM_DISPOSITIVO_OPT_IN",
    ),
  };
}

export async function probePublished() {
  const api = "https://id-riacho1-api-qa.vercel.app";
  const web = "https://id-riacho1-web-hml-git-0d6b26-gustavomarqueslopes-cmds-projects.vercel.app/";
  const official = "https://id-riacho1-web.vercel.app/";
  async function read(url, method = "GET") {
    const response = await fetch(url, { method, redirect: "manual" });
    const text = await response.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch { json = null; }
    return { status: response.status, location: response.headers.get("location") ?? "", json, text: text.slice(0, 400) };
  }
  const casos = [];
  try {
    const meta = await read(`${api}/meta`);
    const ready = await read(`${api}/ready`);
    casos.push({
      id: "EXT-API-META",
      ambiente: "API QA publicada, leitura anônima",
      status: "OBSERVADO",
      esperado: "sourceSha do deploy e estágio non-production, sem sessão",
      obtido: `HTTP ${meta.status}; sourceSha=${meta.json?.sourceSha ?? "ausente"}; stage=${meta.json?.stage ?? "ausente"}; ready HTTP ${ready.status}; commit=${ready.json?.commit ?? "ausente"}; database=${ready.json?.database ?? "ausente"}; mfaBlocking=${ready.json?.mfaBlocking ?? "ausente"}`,
    });
    const groups = await read(`${api}/public/groups`);
    const listed = groups.json?.groups ?? [];
    const phones = listed.filter(group => group.contactWhatsApp);
    const addresses = JSON.stringify(listed);
    casos.push({
      id: "EXT-GRUPOS-PUBLICOS",
      ambiente: "API QA publicada, leitura anônima",
      status: phones.length || /rua |quadra |casa /i.test(addresses) ? "ATENCAO" : "OBSERVADO",
      esperado: "Grupos públicos sem telefone e sem endereço residencial",
      obtido: `HTTP ${groups.status}; grupos ${listed.length}; telefones ${phones.length}; nomes ${listed.map(group => group.name).join(", ") || "nenhum"}`,
    });
    const notices = await read(`${api}/notifications`);
    casos.push({
      id: "EXT-AVISOS-21",
      ambiente: "API QA publicada, sem sessão",
      status: "BLOCKED",
      esperado: "Ler os 21 avisos fictícios existentes sem enviar push",
      obtido: notices.status === 401
        ? "GET /notifications sem sessão respondeu 401. Os 21 avisos do QA não foram lidos. Nenhum push foi enviado."
        : `HTTP ${notices.status}. A lista autenticada não foi aberta e nenhum push foi enviado.`,
    });
  } catch (error) {
    casos.push({
      id: "EXT-API-META",
      ambiente: "API QA publicada",
      status: "BLOCKED",
      esperado: "Ler /meta e /ready",
      obtido: `A leitura anônima falhou: ${error instanceof Error ? error.message : String(error)}`,
    });
  }
  for (const [id, url] of [["EXT-WEB-ALIAS-CONHECIDO", web], ["EXT-WEB-ALIAS-OFICIAL", official]]) {
    try {
      const response = await fetch(url, { redirect: "manual" });
      casos.push({
        id,
        ambiente: "Web publicado, sem sessão",
        status: "BLOCKED",
        esperado: "Sessão autenticada no web 756412ec e na API 8d199d2d. Sem canal autorizado, o caso permanece bloqueado.",
        obtido: `HTTP ${response.status}; location=${response.headers.get("location") ?? "ausente"}. SSO e MFA não foram desligados. Nenhuma credencial foi enviada.`,
      });
    } catch (error) {
      casos.push({
        id,
        ambiente: "Web publicado, sem sessão",
        status: "BLOCKED",
        esperado: "Sessão autenticada no web 756412ec e na API 8d199d2d. Sem canal autorizado, o caso permanece bloqueado.",
        obtido: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return {
    nota: "Leituras anônimas do canal já publicado. Não entram na matriz e não são sessão autenticada. Nenhum segredo foi procurado e nenhum push, e-mail ou pagamento foi enviado.",
    casos,
  };
}

export async function runDeltaPublicado({ api, productRoot, databaseUrl, webUrl, outDir }) {
  fs.mkdirSync(outDir, { recursive: true });
  const lines = [];
  const results = {};
  let draft;
  try {
    draft = await louvorDraft(api, productRoot, databaseUrl);
    results["DELTA-LOUVOR-RASCUNHO"] = draft.row ?? draft;
    lines.push(`rascunho ${results["DELTA-LOUVOR-RASCUNHO"].status}`);
  } catch (error) {
    results["DELTA-LOUVOR-RASCUNHO"] = blockedLocal("DELTA-LOUVOR-RASCUNHO", error instanceof Error ? error.message : String(error), "EXCECAO");
    lines.push(`rascunho exceção`);
  }
  try {
    results["DELTA-LOUVOR-PUBLICAR"] = await louvorPublish(api, draft?.ministryId, draft?.token, productRoot, databaseUrl);
    lines.push(`publicar ${results["DELTA-LOUVOR-PUBLICAR"].status}`);
  } catch (error) {
    results["DELTA-LOUVOR-PUBLICAR"] = blockedLocal("DELTA-LOUVOR-PUBLICAR", error instanceof Error ? error.message : String(error), "EXCECAO");
  }
  try {
    results["DELTA-MODULOS"] = await modules(productRoot, webUrl, outDir);
    lines.push(`modulos ${results["DELTA-MODULOS"].status}`);
  } catch (error) {
    results["DELTA-MODULOS"] = blockedLocal("DELTA-MODULOS", error instanceof Error ? error.message : String(error), "EXCECAO");
  }
  try {
    results["DELTA-AVISOS-CENTRO"] = await notices(api, productRoot, databaseUrl, webUrl, outDir);
    lines.push(`avisos ${results["DELTA-AVISOS-CENTRO"].status}`);
  } catch (error) {
    results["DELTA-AVISOS-CENTRO"] = blockedLocal("DELTA-AVISOS-CENTRO", error instanceof Error ? error.message : String(error), "EXCECAO");
  }
  results["DELTA-AVISOS-PUBLICADOS"] = blockedChannel(
    "DELTA-AVISOS-PUBLICADOS",
    "Os 21 avisos fictícios citados no QA publicado não foram lidos. Não há sessão autorizada neste ambiente e nenhum push foi enviado. A central provada acima é só a massa local descartável.",
    "SEM_SESSAO_PUBLICADA",
  );
  const channels = externalChannels({
    mercadoPagoSource: fs.readFileSync(path.join(productRoot, "apps/api/src/piloto/mercado-pago.service.ts"), "utf8"),
    mailTransport: process.env.EMAIL_TRANSPORT ?? "noop",
  });
  results["DELTA-MP-SANDBOX"] = channels.pagamento;
  results["DELTA-EMAIL"] = channels.email;
  results["DELTA-PUSH-FISICO"] = channels.push;
  return { results, log: lines.join("\n") };
}
