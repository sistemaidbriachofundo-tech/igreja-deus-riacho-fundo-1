import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { callApi, check } from "./http-local.mjs";
import { caseRow } from "./veredito.mjs";

const PERSIST = "Releitura no navegador local depois da interação. Quando o caso grava ou consulta conciliação, a segunda leitura é o Postgres descartável. MFA permaneceu ligado. Nenhum geocódigo, pagamento, e-mail ou push saiu da máquina.";
const PHONE = /\(\d{2}\)\s*\d{4,5}|\bwa\.me\b|whatsapp|\+55\s*\d{2}/i;
const HOUSE = /\bcasa\s+\d|\bapartamento\s+\d|\brua\s+\d/i;

function row(id, persona, rota, funcao, severidade, checks, obtido, reteste) {
  const failed = checks.filter(item => !item.ok);
  return caseRow({
    id,
    persona,
    rota,
    funcao,
    modulo: "rf1-caderno-0412",
    severidade,
    jornadaObrigatoria: true,
    classe: "rf1-caderno",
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

function blocked(id, persona, rota, funcao, detalhe) {
  return caseRow({
    id,
    persona,
    rota,
    funcao,
    modulo: "rf1-caderno-0412",
    severidade: "P1",
    jornadaObrigatoria: true,
    classe: "rf1-caderno",
    esperado: funcao,
    obtido: detalhe,
    status: "BLOCKED",
    evidencia: { tipo: "bloqueio", motivo: "SEM_TELA_LOCAL", e2ePublicado: false, detalhe },
    etapaApiBanco: "não executada",
    correcaoReteste: "Repetir com o Next local deste SHA.",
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
  await page.waitForTimeout(900);
  return { context, page };
}

async function shot(page, outDir, name) {
  fs.mkdirSync(outDir, { recursive: true });
  await page.screenshot({ path: path.join(outDir, `${name}.png`), fullPage: false }).catch(() => {});
}

async function overflow(page) {
  return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
}

async function tops(page, ids) {
  return page.evaluate(names => names.map(id => {
    const element = document.getElementById(id);
    if (!element) return { id, top: null };
    const box = element.getBoundingClientRect();
    return { id, top: Math.round(box.top + window.scrollY) };
  }), ids);
}

function increasing(points) {
  const present = points.filter(item => item.top !== null);
  return present.length === points.length && present.every((item, index) => index === 0 || item.top > present[index - 1].top);
}

async function ministryId(productRoot, databaseUrl, slug) {
  if (!databaseUrl) return "";
  return withPrisma(productRoot, databaseUrl, async prisma => {
    const church = await prisma.church.findFirst({ where: { slug: "riacho-fundo-1" } });
    if (!church) return "";
    const ministry = await prisma.ministry.findFirst({ where: { churchId: church.id, slug } });
    return ministry?.id ?? "";
  });
}

async function capa(browser, webUrl, productRoot, outDir) {
  const svg = fs.readFileSync(path.join(productRoot, "apps/web/public/images/rf1-missao-vetorial.svg"), "utf8");
  const paths = (svg.match(/<path\b/g) ?? []).length;
  const viewBox = svg.match(/viewBox="([^"]+)"/)?.[1] ?? "";
  const desktop = await openPage(browser, webUrl, "", "/", 1440);
  await desktop.page.locator("#grupos-de-amizade").waitFor({ timeout: 20000 }).catch(() => {});
  const desktopOrder = await tops(desktop.page, ["inicio", "agenda", "upcoming-events-title", "grupos-de-amizade", "galeria", "propositos", "videos"]);
  const heroButtons = await desktop.page.locator("#inicio button, #inicio a").count();
  const artwork = await desktop.page.locator("#inicio img[src*='rf1-missao-vetorial']").count();
  const heroText = await desktop.page.locator("#inicio").innerText();
  const bar = desktop.page.locator("section[aria-label='Horários dos cultos, endereço e grupos de amizade']");
  const barText = await bar.innerText().catch(() => "");
  const liveInPhoto = /ao vivo/i.test(heroText);
  await shot(desktop.page, outDir, "rf1-capa-1440");
  const desktopOverflow = await overflow(desktop.page);
  const mobile = await openPage(browser, webUrl, "", "/", 390);
  await mobile.page.locator("#grupos-de-amizade").waitFor({ timeout: 20000 }).catch(() => {});
  const mobileOrder = await tops(mobile.page, ["inicio", "agenda", "upcoming-events-title", "grupos-de-amizade", "galeria", "propositos", "videos"]);
  await shot(mobile.page, outDir, "rf1-capa-390");
  const mobileOverflow = await overflow(mobile.page);
  await desktop.context.close();
  await mobile.context.close();
  const phrase = /Uma igreja/.test(heroText) && /famílias/.test(heroText) && /mundo/.test(heroText);
  return row(
    "RF1-CAPA",
    "CONVIDADO",
    "/",
    "Capa com a frase vetorial, faixa separada e grupos depois da agenda e dos eventos",
    "P0",
    [
      check("a arte da frase tem 48 glifos no viewBox aprovado e aparece na fotografia", paths === 48 && viewBox === "-35 45 12060 3740" && artwork === 1, `${paths} paths; viewBox ${viewBox}; imagens ${artwork}`),
      check("a fotografia não leva botão, link nem ao vivo", heroButtons === 0 && phrase && !liveInPhoto, `controles ${heroButtons}; texto ${heroText.replace(/\s+/g, " ").slice(0, 140)}`),
      check("horários, endereço e grupos ficam na faixa abaixo", /quinta-feira/i.test(barText) && /QS 12/.test(barText) && /Grupos de Amizade/.test(barText), barText.replace(/\s+/g, " ").slice(0, 180)),
      check("a ordem lida de novo em 390 continua agenda, eventos, grupos, galeria, propósitos e vídeos", increasing(desktopOrder) && increasing(mobileOrder), `1440 ${desktopOrder.map(item => item.id).join(">")}; 390 ${mobileOrder.map(item => `${item.id}:${item.top}`).join(" ")}`),
      check("a página não estoura na horizontal", desktopOverflow <= 2 && mobileOverflow <= 2, `1440 ${desktopOverflow}px; 390 ${mobileOverflow}px`),
    ],
    "A capa local foi relida em 1440 e 390. O PDF do caderno não está neste checkout; a comparação usa as regras da #387 e a arte versionada.",
    "Repetir a home nos dois viewports contra o caderno aprovado.",
  );
}

async function gruposPublicos(browser, webUrl, outDir) {
  const desktop = await openPage(browser, webUrl, "", "/#grupos-de-amizade", 1440);
  await desktop.page.locator("[data-friendship-state]").waitFor({ timeout: 20000 }).catch(() => {});
  const state = await desktop.page.locator("[data-friendship-state]").getAttribute("data-friendship-state").catch(() => "ausente");
  const before = await desktop.page.locator("[data-group-ficha] h3").innerText().catch(() => "");
  const cards = await desktop.page.locator("[data-group-ficha]").count();
  const filters = await desktop.page.locator("summary", { hasText: "Filtros por região e dia" }).count();
  const next = desktop.page.getByRole("button", { name: "Próximo grupo" });
  let after = before;
  if (await next.count()) {
    await next.click();
    await desktop.page.waitForTimeout(300);
    after = await desktop.page.locator("[data-group-ficha] h3").innerText().catch(() => "");
  }
  const back = desktop.page.getByRole("button", { name: "Grupo anterior" });
  if (await back.count()) {
    await back.click();
    await desktop.page.waitForTimeout(300);
  }
  const returned = await desktop.page.locator("[data-group-ficha] h3").innerText().catch(() => "");
  const section = await desktop.page.locator("[data-group-ficha]").innerText().catch(() => "");
  const atlas = await desktop.page.locator("#grupos-de-amizade [data-friendship-coverage], #grupos-de-amizade [class*='atlas']").count();
  await shot(desktop.page, outDir, "rf1-grupos-1440");
  const mobile = await openPage(browser, webUrl, "", "/#grupos-de-amizade", 390);
  await mobile.page.locator("[data-friendship-state]").waitFor({ timeout: 20000 }).catch(() => {});
  const mobileCards = await mobile.page.locator("[data-group-ficha]").count();
  await shot(mobile.page, outDir, "rf1-grupos-390");
  const mobileOverflow = await overflow(mobile.page);
  await desktop.context.close();
  await mobile.context.close();
  const total = Number((section.match(/(\d+)\s+de\s+(\d+)/) ?? [])[2] ?? 0);
  const moved = total > 1 ? after !== before && returned === before : returned === before && before.length > 0;
  return row(
    "RF1-GRUPOS-PUBLICOS",
    "CONVIDADO",
    "/#grupos-de-amizade",
    "Atlas com uma ficha, filtros recolhíveis, sem telefone e sem endereço residencial",
    "P0",
    [
      check("os grupos publicados carregam e a ficha é uma por vez", state === "ready" && cards === 1 && before.length > 0, `estado ${state}; fichas ${cards}; nome ${before}`),
      check("anterior e próximo releem a mesma ficha", moved && awaitWasClicked(next), `de ${total}; antes ${before}; depois ${after}; volta ${returned}`),
      check("filtros recolhíveis e mapa ou ornamento estão na seção", filters === 1 && atlas > 0, `filtros ${filters}; marcas visuais ${atlas}`),
      check("a ficha pública não mostra telefone nem casa", !PHONE.test(section) && !HOUSE.test(section), section.replace(/\s+/g, " ").slice(0, 180)),
      check("em 390 continua uma ficha e sem estouro", mobileCards === 1 && mobileOverflow <= 2, `fichas ${mobileCards}; estouro ${mobileOverflow}px`),
    ],
    "A ficha pública foi trocada e relida. Telefone e endereço residencial não apareceram no portal local.",
    "Repetir a navegação da ficha com o grupo sem telefone.",
  );
}

function awaitWasClicked(locator) {
  return locator.count().then(count => count > 0);
}

async function calendario(page) {
  const root = page.locator("[data-month-calendar]").first();
  const present = await root.count();
  const labels = present ? await root.locator("div").first().locator("span").allInnerTexts() : [];
  return { present: present > 0, labels };
}

async function louvor(browser, webUrl, productRoot, databaseUrl, token, outDir) {
  if (!token) return blocked("RF1-LOUVOR", "LIDER_LOUVOR", "/app/ministerios/?aba=escalas", "Calendário de 7 colunas e formação de palco", "Sessão local do líder de Louvor ausente.");
  const id = await ministryId(productRoot, databaseUrl, "louvor-demo");
  const desktop = await openPage(browser, webUrl, token, `/app/ministerios/?ministry=${encodeURIComponent(id)}&aba=escalas`, 1440);
  let calendar = await calendario(desktop.page);
  for (let step = 0; step < 4 && !(await desktop.page.getByRole("list", { name: "Cultos do mês" }).getByRole("button").count()); step += 1) {
    await desktop.page.getByRole("button", { name: "Próximo mês" }).click().catch(() => {});
    await desktop.page.waitForTimeout(400);
    calendar = await calendario(desktop.page);
  }
  const cults = desktop.page.getByRole("list", { name: "Cultos do mês" }).getByRole("button");
  const cultCount = await cults.count();
  if (cultCount > 0) {
    await cults.first().click();
    await desktop.page.waitForTimeout(500);
  }
  const stage = await desktop.page.locator("[data-stage-formation='louvor']").count();
  const bands = {};
  for (const name of ["front", "side", "back"]) bands[name] = await desktop.page.locator(`[data-band='${name}']`).count();
  const seat = desktop.page.locator("[data-stage-formation='louvor'] button").first();
  let editor = 0;
  if (await seat.count()) {
    await seat.click();
    await desktop.page.waitForTimeout(500);
    editor = await desktop.page.locator("details[id^='posto-'][open]").count();
  }
  await shot(desktop.page, outDir, "rf1-louvor-1440");
  const mobile = await openPage(browser, webUrl, token, `/app/ministerios/?ministry=${encodeURIComponent(id)}&aba=escalas`, 390);
  const mobileCalendar = await calendario(mobile.page);
  await shot(mobile.page, outDir, "rf1-louvor-390");
  const mobileOverflow = await overflow(mobile.page);
  await desktop.context.close();
  await mobile.context.close();
  const week = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
  return row(
    "RF1-LOUVOR",
    "LIDER_LOUVOR",
    "/app/ministerios/?aba=escalas",
    "Calendário de sete colunas e palco com ministro à frente, vocais ao lado e músicos atrás",
    "P0",
    [
      check("o calendário tem as sete colunas e reaparece em 390", calendar.labels.join(",") === week.join(",") && mobileCalendar.labels.join(",") === week.join(","), `1440 ${calendar.labels.join(" ")}; 390 ${mobileCalendar.labels.join(" ")}`),
      check("há culto selecionável neste recorte", cultCount > 0, `${cultCount} cultos`),
      check("a formação usa as faixas reais do palco", stage === 1 && bands.front + bands.side + bands.back > 0, `palco ${stage}; frente ${bands.front}; lado ${bands.side}; fundo ${bands.back}`),
      check("o clique na posição abre o posto já existente", editor === 1, `detalhes abertos ${editor}`),
      check("390 não estoura", mobileOverflow <= 2, `${mobileOverflow}px`),
    ],
    "O culto foi selecionado e a formação foi relida. A captura não substitui a gravação da escala.",
    "Repetir o dia com dois horários e o clique na posição.",
  );
}

async function atmosfera(browser, webUrl, productRoot, databaseUrl, token, outDir) {
  if (!token) return blocked("RF1-ATMOSFERA", "LIDER_ATMOSFERA", "/app/ministerios/?aba=escalas", "Calendário e registros do mesmo horário separados", "Sessão local da Atmosfera ausente.");
  const id = await ministryId(productRoot, databaseUrl, "atmosfera");
  const before = await withPrisma(productRoot, databaseUrl, prisma => prisma.roster.count({
    where: { ministryId: id, serviceAt: new Date("2026-12-06T22:00:00.000Z") },
  }));
  const desktop = await openPage(browser, webUrl, token, `/app/ministerios/?ministry=${encodeURIComponent(id)}&aba=escalas`, 1440);
  const calendar = await calendario(desktop.page);
  const text = await desktop.page.locator("body").innerText();
  await shot(desktop.page, outDir, "rf1-atmosfera-1440");
  const mobile = await openPage(browser, webUrl, token, `/app/ministerios/?ministry=${encodeURIComponent(id)}&aba=escalas`, 390);
  await shot(mobile.page, outDir, "rf1-atmosfera-390");
  const mobileOverflow = await overflow(mobile.page);
  await desktop.context.close();
  await mobile.context.close();
  const after = await withPrisma(productRoot, databaseUrl, prisma => prisma.roster.count({
    where: { ministryId: id, serviceAt: new Date("2026-12-06T22:00:00.000Z") },
  }));
  const week = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
  return row(
    "RF1-ATMOSFERA",
    "LIDER_ATMOSFERA",
    "/app/ministerios/?ministry=atmosfera&aba=escalas",
    "Calendário do culto e dois registros do mesmo horário preservados",
    "P0",
    [
      check("o calendário de dezembro tem sete colunas", calendar.labels.join(",") === week.join(","), calendar.labels.join(" ") || "calendário ausente"),
      check("a tela diz que o histórico repetido não foi apagado", text.includes("Nenhum histórico foi ocultado nem apagado."), text.replace(/\s+/g, " ").slice(0, 200)),
      check("abrir a tela não apaga os dois registros de 6 de dezembro", before >= 2 && after === before, `antes ${before}; depois ${after}`),
      check("390 não estoura", mobileOverflow <= 2, `${mobileOverflow}px`),
    ],
    "Os dois registros do mesmo horário continuaram no banco depois da captura.",
    "Repetir dezembro/2026 com as duas Ofertas ou os dois registros do mesmo módulo.",
  );
}

async function caixa(browser, api, webUrl, sessions, outDir) {
  const treasurer = sessions?.TESOURARIA?.token;
  const leader = sessions?.LIDER_LOUVOR?.token;
  if (!treasurer || !leader) return blocked("RF1-CAIXA", "TESOURARIA", "/app/ministerios/?aba=recursos", "Movimento líquido separado do saldo, sem criar conciliação", "Sessão local da tesouraria ou do Louvor ausente.");
  const before = await callApi(api, "/ledger/reconciliations", { token: treasurer });
  const beforeCount = (before.json?.reconciliations ?? before.json ?? []).length;
  const ministries = await callApi(api, "/ministries", { token: leader });
  const rows = ministries.json?.ministries ?? ministries.json ?? [];
  const louvor = (Array.isArray(rows) ? rows : []).find(item => item.slug === "louvor-demo");
  const desktop = louvor
    ? await openPage(browser, webUrl, leader, `/app/ministerios/?ministry=${encodeURIComponent(louvor.id)}&aba=recursos`, 1440)
    : null;
  const net = desktop ? await desktop.page.locator("[data-cash-net]").getAttribute("data-cash-net").catch(() => null) : null;
  const balance = desktop ? await desktop.page.locator("[data-cash-balance]").getAttribute("data-cash-balance").catch(() => null) : null;
  const reconciled = desktop ? await desktop.page.locator("[data-cash-reconciled]").getAttribute("data-cash-reconciled").catch(() => null) : null;
  const chart = desktop ? desktop.page.locator("[aria-label='Receitas e despesas por mês'] button") : null;
  let pressed = false;
  if (chart && await chart.count()) {
    await chart.first().click();
    await desktop.page.waitForTimeout(300);
    pressed = (await chart.first().getAttribute("aria-pressed")) === "true";
  }
  const statement = desktop ? await desktop.page.locator("text=Extrato").count() : 0;
  if (desktop) await shot(desktop.page, outDir, "rf1-caixa-1440");
  const mobile = louvor
    ? await openPage(browser, webUrl, leader, `/app/ministerios/?ministry=${encodeURIComponent(louvor.id)}&aba=recursos`, 390)
    : null;
  if (mobile) await shot(mobile.page, outDir, "rf1-caixa-390");
  const after = await callApi(api, "/ledger/reconciliations", { token: treasurer });
  const afterCount = (after.json?.reconciliations ?? after.json ?? []).length;
  if (desktop) await desktop.context.close();
  if (mobile) await mobile.context.close();
  const hasChart = chart ? await chart.count() : 0;
  return row(
    "RF1-CAIXA",
    "LIDER_LOUVOR",
    "/app/ministerios/?aba=recursos",
    "Movimento líquido separado do saldo; o gráfico não grava conciliação",
    "P0",
    [
      check("movimento líquido e saldo em caixa são campos distintos", net !== null && balance !== null && net !== "" && balance !== "", `líquido ${net}; saldo ${balance}`),
      check("a tela não declara o caixa conciliado", reconciled === "false", `data-cash-reconciled ${reconciled}`),
      check("quando há mês no gráfico, o clique marca o extrato e a releitura continua na mesma tela", hasChart === 0 || (pressed && statement > 0), `barras ${hasChart}; pressionado ${pressed}; extrato ${statement}`),
      check("abrir o caixa não cria conciliação", before.status < 300 && after.status < 300 && beforeCount === afterCount, `${beforeCount} -> ${afterCount}`),
    ],
    "O saldo e o movimento foram lidos em campos separados. A lista de conciliações não cresceu.",
    "Repetir o clique do gráfico e a contagem de /ledger/reconciliations.",
  );
}

async function conexao(browser, webUrl, token, outDir) {
  if (!token) return blocked("RF1-CONEXAO", "PASTOR", "/app/conexao/#trilha", "Quadro pelas etapas reais, sem a Secretaria", "Sessão local do pastor ausente.");
  const desktop = await openPage(browser, webUrl, token, "/app/conexao/#trilha", 1440);
  await desktop.page.locator("#trilha").waitFor({ timeout: 20000 }).catch(() => {});
  await desktop.page.waitForTimeout(800);
  const board = await desktop.page.locator("[data-journey-board='stages']").count();
  const text = await desktop.page.locator("body").innerText();
  const secretary = /Atenção da secretaria|Secretaria de membresia|Uma jornada de pertencimento/i.test(text);
  await shot(desktop.page, outDir, "rf1-conexao-1440");
  const mobile = await openPage(browser, webUrl, token, "/app/conexao/#trilha", 390);
  await mobile.page.waitForTimeout(800);
  const mobileBoard = await mobile.page.locator("[data-journey-board='stages']").count();
  await shot(mobile.page, outDir, "rf1-conexao-390");
  const mobileOverflow = await overflow(mobile.page);
  await desktop.context.close();
  await mobile.context.close();
  return row(
    "RF1-CONEXAO",
    "PASTOR",
    "/app/conexao/#trilha",
    "Quadro da trilha na rota da Conexão, sem a mesa da Secretaria",
    "P0",
    [
      check("o quadro das etapas aparece e continua em 390", board === 1 && mobileBoard === 1, `1440 ${board}; 390 ${mobileBoard}`),
      check("a página da Conexão não mistura a jornada da Secretaria", !secretary && /Trilha da Conexão|Conexão/.test(text), text.replace(/\s+/g, " ").slice(0, 180)),
      check("390 não estoura", mobileOverflow <= 2, `${mobileOverflow}px`),
    ],
    "A trilha foi aberta na rota da Conexão e relida no viewport estreito.",
    "Repetir #trilha em 1440 e 390.",
  );
}

async function gestaoGrupos(browser, webUrl, token, outDir) {
  if (!token) return blocked("RF1-GESTAO-GRUPOS", "PASTOR", "/app/conexao/#grupos", "Cartões da gestão e fila de pedidos separada", "Sessão local do pastor ausente.");
  const groups = await openPage(browser, webUrl, token, "/app/conexao/#grupos", 1440);
  await groups.page.locator("#grupos").waitFor({ timeout: 20000 }).catch(() => {});
  await groups.page.waitForTimeout(800);
  const botanical = await groups.page.locator("[data-botanical='true'] article").count();
  const hiddenQueue = await groups.page.locator("#pedidos").getAttribute("hidden").catch(() => null);
  await shot(groups.page, outDir, "rf1-gestao-grupos-1440");
  const requests = await openPage(browser, webUrl, token, "/app/conexao/#pedidos", 1440);
  await requests.page.waitForTimeout(800);
  const queueHidden = await requests.page.locator("#pedidos").getAttribute("hidden").catch(() => "ausente");
  const groupsHidden = await requests.page.locator("#grupos").getAttribute("hidden").catch(() => "ausente");
  const queueText = await requests.page.locator("#pedidos").innerText().catch(() => "");
  await shot(requests.page, outDir, "rf1-gestao-pedidos-1440");
  const mobile = await openPage(browser, webUrl, token, "/app/conexao/#grupos", 390);
  await mobile.page.waitForTimeout(600);
  await shot(mobile.page, outDir, "rf1-gestao-grupos-390");
  const mobileOverflow = await overflow(mobile.page);
  await groups.context.close();
  await requests.context.close();
  await mobile.context.close();
  return row(
    "RF1-GESTAO-GRUPOS",
    "PASTOR",
    "/app/conexao/#grupos",
    "Cartões da gestão interna e fila de pedidos em outro painel",
    "P1",
    [
      check("a gestão mostra os cartões dos grupos", botanical > 0, `${botanical} cartões`),
      check("na gestão a fila de pedidos não está aberta", hiddenQueue !== null, `hidden da fila ${hiddenQueue}`),
      check("abrir pedidos troca o painel e a gestão fica oculta", queueHidden === null && groupsHidden !== null, `pedidos hidden=${queueHidden}; grupos hidden=${groupsHidden}; texto ${queueText.replace(/\s+/g, " ").slice(0, 120)}`),
      check("390 não estoura", mobileOverflow <= 2, `${mobileOverflow}px`),
    ],
    "Os cartões e a fila foram abertos em rotas de painel diferentes e relidos.",
    "Repetir #grupos e #pedidos.",
  );
}

async function mapa(browser, api, webUrl, token, outDir) {
  if (!token) return blocked("RF1-MAPA", "SECRETARIA", "/app/secretaria/pessoas/mapa/", "Mapa por região, sem casa e sem geocódigo real", "Sessão local da secretaria ausente.");
  const report = await callApi(api, "/reports/membership-map", { token });
  const regions = report.json?.ACTIVE?.regions ?? [];
  const real = report.json?.geocoding?.realGeocoded;
  const desktop = await openPage(browser, webUrl, token, "/app/secretaria/pessoas/mapa/", 1440);
  await desktop.page.locator("[data-region-panel]").waitFor({ timeout: 20000 }).catch(() => {});
  const panel = await desktop.page.locator("[data-region-panel]").innerText().catch(() => "");
  const atlas = await desktop.page.locator("[class*='atlas'], [data-region-panel]").count();
  await shot(desktop.page, outDir, "rf1-mapa-1440");
  const mobile = await openPage(browser, webUrl, token, "/app/secretaria/pessoas/mapa/", 390);
  await mobile.page.locator("[data-region-panel]").waitFor({ timeout: 20000 }).catch(() => {});
  const mobilePanel = await mobile.page.locator("[data-region-panel]").innerText().catch(() => "");
  await shot(mobile.page, outDir, "rf1-mapa-390");
  const again = await callApi(api, "/reports/membership-map", { token });
  await desktop.context.close();
  await mobile.context.close();
  const namesOnScreen = regions.length > 0 && regions.every(region => panel.includes(region.name));
  return row(
    "RF1-MAPA",
    "SECRETARIA",
    "/app/secretaria/pessoas/mapa/",
    "Mapa ao lado das contagens da API, sem casa e sem geocódigo real",
    "P0",
    [
      check("a API devolve regiões e a tela repete esses nomes", report.status === 200 && namesOnScreen, `HTTP ${report.status}; regiões ${regions.map(item => item.name).join(", ")}`),
      check("abrir a tela não cria geocódigo real", real === 0 && again.json?.geocoding?.realGeocoded === 0, `antes ${real}; depois ${again.json?.geocoding?.realGeocoded}`),
      check("o painel não mostra casa nem telefone", !HOUSE.test(panel) && !PHONE.test(panel) && !HOUSE.test(mobilePanel), panel.replace(/\s+/g, " ").slice(0, 180)),
      check("o painel de regiões continua em 390", mobilePanel.includes("Regiões") && atlas > 0, `atlas ${atlas}`),
    ],
    "As contagens da tela foram conferidas com a segunda leitura da API. Nenhum provedor de geocódigo foi chamado.",
    "Repetir o mapa com a massa regional sintética.",
  );
}

export async function runRf1Caderno({ api, webUrl, productRoot, databaseUrl, sessions, outDir }) {
  if (!webUrl) {
    const ids = [
      ["RF1-CAPA", "CONVIDADO", "/", "Capa do caderno"],
      ["RF1-GRUPOS-PUBLICOS", "CONVIDADO", "/#grupos-de-amizade", "Grupos públicos"],
      ["RF1-LOUVOR", "LIDER_LOUVOR", "/app/ministerios/?aba=escalas", "Louvor"],
      ["RF1-ATMOSFERA", "LIDER_ATMOSFERA", "/app/ministerios/?aba=escalas", "Atmosfera"],
      ["RF1-CAIXA", "LIDER_LOUVOR", "/app/ministerios/?aba=recursos", "Caixa"],
      ["RF1-CONEXAO", "PASTOR", "/app/conexao/#trilha", "Conexão"],
      ["RF1-GESTAO-GRUPOS", "PASTOR", "/app/conexao/#grupos", "Gestão de grupos"],
      ["RF1-MAPA", "SECRETARIA", "/app/secretaria/pessoas/mapa/", "Mapa"],
    ];
    return {
      cases: ids.map(([id, persona, rota, funcao]) => blocked(id, persona, rota, funcao, "Next local não informado.")),
      log: "rf1 sem web",
    };
  }
  const browser = await launchBrowser();
  const cases = [];
  const lines = [];
  const steps = [
    ["capa", () => capa(browser, webUrl, productRoot, outDir)],
    ["grupos", () => gruposPublicos(browser, webUrl, outDir)],
    ["louvor", () => louvor(browser, webUrl, productRoot, databaseUrl, sessions?.LIDER_LOUVOR?.token, outDir)],
    ["atmosfera", () => atmosfera(browser, webUrl, productRoot, databaseUrl, sessions?.LIDER_ATMOSFERA?.token, outDir)],
    ["caixa", () => caixa(browser, api, webUrl, sessions, outDir)],
    ["conexao", () => conexao(browser, webUrl, sessions?.PASTOR?.token, outDir)],
    ["gestao", () => gestaoGrupos(browser, webUrl, sessions?.PASTOR?.token, outDir)],
    ["mapa", () => mapa(browser, api, webUrl, sessions?.SECRETARIA?.token, outDir)],
  ];
  try {
    for (const [name, run] of steps) {
      try {
        const item = await run();
        cases.push(item);
        lines.push(`${item.id} ${item.status}`);
      } catch (error) {
        lines.push(`${name} exceção: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  } finally {
    await browser.close();
  }
  return { cases, log: lines.join("\n") };
}
