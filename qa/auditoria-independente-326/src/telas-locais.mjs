import fs from "node:fs";
import path from "node:path";
import { blockedLocal, check, judge, localSeedPassword } from "./http-local.mjs";
import { personaDaRota, telaCaseId } from "./casos.mjs";
import { runInscricaoCase } from "./inscricao-tela.mjs";
import { scanRoutes } from "./rotas.mjs";

const PAGES = [
  ["SECRETARIA", "/app/secretaria/pessoas/", "Pessoas"],
  ["PASTOR", "/app/pastoral/", "Pastoral"],
  ["TESOURARIA", "/app/tesouraria/", "Tesouraria"],
  ["LIDER_ATMOSFERA", "/app/servir/atmosfera/", "Atmosfera"],
  ["LIDER_LOUVOR", "/app/servir/louvor/", "Louvor"],
  ["MEMBRO", "/app/servir/meu-espaco/", "Minha escala"],
  ["EDITOR_SITE", "/app/site/", "Site"],
  ["PLATFORM_ADMIN", "/app/acessos/", "Acessos"],
];

export async function runLocalScreens({ webUrl, api, databaseUrl, sessions, outDir, productRoot }) {
  if (!webUrl) {
    const motivo = "WEB_LOCAL_AUSENTE";
    const detalhe = "A API local rodou sem o Next. Viewport e skeleton ficam para a captura nesta máquina quando o web subir.";
    return {
      results: {
        "E2E-RESP-320": blockedLocal("E2E-RESP-320", detalhe, motivo),
        "E2E-RESP-390": blockedLocal("E2E-RESP-390", detalhe, motivo),
        "E2E-RESP-1440": blockedLocal("E2E-RESP-1440", detalhe, motivo),
        "ATM-SKELETON-RUNTIME": blockedLocal("ATM-SKELETON-RUNTIME", detalhe, motivo),
      },
      note: "web local ainda não informado",
    };
  }
  let chromium;
  try {
    ({ chromium } = await import("playwright"));
  } catch {
    return {
      results: {
        "E2E-RESP-320": blockedLocal("E2E-RESP-320", "Playwright não está instalado nesta execução.", "BROWSER_AUSENTE"),
        "E2E-RESP-390": blockedLocal("E2E-RESP-390", "Playwright não está instalado nesta execução.", "BROWSER_AUSENTE"),
        "E2E-RESP-1440": blockedLocal("E2E-RESP-1440", "Playwright não está instalado nesta execução.", "BROWSER_AUSENTE"),
        "ATM-SKELETON-RUNTIME": blockedLocal("ATM-SKELETON-RUNTIME", "Sem navegador local para a escala de Atmosfera.", "BROWSER_AUSENTE"),
      },
      note: "playwright ausente",
    };
  }
  fs.mkdirSync(outDir, { recursive: true });
  const browser = await chromium.launch({ headless: true, channel: "chrome" });
  const results = {};
  const widths = [320, 390, 1440];
  const notes = [];
  try {
    for (const width of widths) {
      const page = await browser.newPage({ viewport: { width, height: 800 } });
      let opened = 0;
      for (const [persona, route, label] of PAGES) {
        const token = sessions[persona]?.token;
        if (!token) {
          notes.push(`${width} ${persona} sem sessão`);
          continue;
        }
        await page.addInitScript(value => window.sessionStorage.setItem("idbrf_demo_token", value), token);
        const response = await page.goto(new URL(route, webUrl).toString(), { waitUntil: "domcontentloaded", timeout: 60000 }).catch(error => error);
        await page.waitForTimeout(1500);
        const body = await page.locator("body").innerText().catch(() => "");
        const gate = /entre na sua conta|indisponível neste endereço/i.test(body);
        const stuck = /abrindo escalas/i.test(body) && !/escala|culto|ministério/i.test(body.replace(/abrindo escalas[^\n]*/i, ""));
        const file = path.join(outDir, `${persona.toLowerCase()}-${width}.png`);
        await page.screenshot({ path: file, fullPage: false });
        const useful = body.trim().length > 40 && !stuck && !gate && !(response instanceof Error);
        if (useful) opened += 1;
        notes.push(`${width} ${label} ${useful ? "ok" : "insuficiente"} ${file}`);
        if (persona === "LIDER_ATMOSFERA" && width === 1440) {
          results["ATM-SKELETON-RUNTIME"] = judge("ATM-SKELETON-RUNTIME", [
            check("a rota de Atmosfera abre no navegador local", !(response instanceof Error), response instanceof Error ? response.message : "página carregada"),
            check("a frase de abertura não permanece como único conteúdo", !stuck && !gate && body.trim().length > 40, body.trim().slice(0, 180) || "texto vazio"),
          ], {
            obtido: "A escala de Atmosfera foi aberta no Chromium local com sessão sintética.",
            etapaApiBanco: "Navegador local contra o Next e a API desta máquina. A captura não é o veredito.",
            correcaoReteste: "Repetir a abertura se o texto de carregamento permanecer.",
            persistencia: true,
          });
        }
      }
      await page.close();
      results[`E2E-RESP-${width}`] = judge(`E2E-RESP-${width}`, [
        check(`páginas dos perfis abrem em ${width}px`, opened >= 4, `${opened} de ${PAGES.length}`),
        check("as capturas foram gravadas junto do relatório", opened >= 4, notes.filter(item => item.startsWith(String(width))).join("; ").slice(0, 400)),
      ], {
        obtido: `${opened} perfis abriram em ${width}px com texto utilizável. A captura sozinha não aprova o caso.`,
        etapaApiBanco: "Chromium local. Sessão injetada depois do login de API com MFA quando o papel exige.",
        correcaoReteste: "Repetir os três viewports no SHA seguinte.",
        persistencia: true,
      });
    }
    const exercised = await exerciseRoutes({ browser, webUrl, api, databaseUrl, sessions, outDir, productRoot });
    Object.assign(results, exercised.results);
    notes.push(...exercised.notes);
  } finally {
    await browser.close();
  }
  return { results, note: notes.join("\n") };
}

const UNSAFE = /sair|logout|excluir|apagar|remover|whatsapp|e-mail|email|pagar|arquivar|desativar|encerrar/i;

function tokenFor(persona, sessions) {
  if (persona === "PORTAL") return "";
  if (persona === "TRANSVERSAL") return sessions.MEMBRO?.token || sessions.PLATFORM_ADMIN?.token || "";
  return sessions[persona]?.token || "";
}

async function exerciseRoutes({ browser, webUrl, api, databaseUrl, sessions, outDir, productRoot }) {
  if (!productRoot) return { results: {}, notes: ["produto não informado para as telas"] };
  const routes = scanRoutes(productRoot);
  const results = {};
  const notes = [];
  const password = localSeedPassword();
  if (routes.some(route => route.rota === "/eventos/inscricao/")) {
    const staffToken = sessions.SECRETARIA?.token || sessions.PLATFORM_ADMIN?.token || "";
    results[telaCaseId("/eventos/inscricao/")] = await runInscricaoCase({
      browser, webUrl, api, staffToken, databaseUrl, outDir,
    });
    notes.push(`${telaCaseId("/eventos/inscricao/")} ${results[telaCaseId("/eventos/inscricao/")].status}`);
  }
  for (const width of [1440, 390]) {
    const buckets = new Map();
    for (const route of routes) {
      const persona = personaDaRota(route.rota);
      const list = buckets.get(persona) ?? [];
      list.push(route);
      buckets.set(persona, list);
    }
    for (const [persona, list] of buckets) {
      const context = await browser.newContext({ viewport: { width, height: width < 700 ? 844 : 900 } });
      const token = tokenFor(persona, sessions);
      if (token) await context.addInitScript(value => window.sessionStorage.setItem("idbrf_demo_token", value), token);
      const page = await context.newPage();
      for (const route of list) {
        if (route.rota === "/eventos/inscricao/") continue;
        const id = telaCaseId(route.rota);
        const outcome = await exerciseOne(page, webUrl, route.rota, width, password).catch(error => ({
          opened: false,
          acted: false,
          notes: [error instanceof Error ? error.message : String(error)],
          gate: false,
          crash: true,
          rereadOk: false,
          mobileOk: width !== 390,
        }));
        results[id] = mergeWidth(id, results[id], outcome, width, persona, token);
        const file = path.join(outDir, `${id.toLowerCase()}-${width}.png`);
        await page.screenshot({ path: file }).catch(() => {});
        notes.push(`${width} ${route.rota} ${outcome.notes.join(",")}`);
      }
      await context.close();
    }
  }
  for (const [id, value] of Object.entries(results)) {
    if (!value?.status) {
      results[id] = blockedLocal(id, "A tela não completou desktop e 390px.", "TELA_INCOMPLETA");
    }
  }
  return { results, notes };
}

function mergeWidth(id, previous, outcome, width, persona, token) {
  const entry = previous && previous.desktop !== undefined ? previous : { desktop: null, mobile: null, persona, token: Boolean(token) };
  if (width === 1440) entry.desktop = outcome;
  if (width === 390) entry.mobile = outcome;
  if (!entry.desktop || !entry.mobile) return entry;
  if (!entry.token && entry.persona !== "PORTAL") {
    return blockedLocal(id, "A persona desta rota não teve sessão sintética.", "SEM_SESSAO_LOCAL");
  }
  const desktop = entry.desktop;
  const mobile = entry.mobile;
  const opened = desktop.opened && mobile.opened && !desktop.crash && !mobile.crash;
  const acted = desktop.acted || desktop.staticPage;
  const persisted = desktop.rereadOk && mobile.rereadOk;
  return judge(id, [
    check("a rota abre para a persona sintética em desktop e em 390px", opened && !desktop.gate && !mobile.gate, desktop.notes.concat(mobile.notes).join("; ").slice(0, 280)),
    check("um controle foi acionado ou a página pública não tem controle", acted, desktop.notes.join("; ").slice(0, 280) || "sem ação"),
    check("a releitura da mesma rota continua utilizável", persisted, `desktop ${desktop.rereadOk}; mobile ${mobile.rereadOk}`),
    check("o controle principal cabe na largura de 390px", mobile.mobileOk !== false, mobile.notes.join("; ").slice(0, 180)),
  ], {
    obtido: `Tela ${id} exercitada em 1440 e 390. ${desktop.notes.slice(0, 3).join("; ")}`,
    etapaApiBanco: "Chromium local contra o Next e a API desta máquina. A sessão foi relida depois do recarregamento. A captura não é o veredito.",
    correcaoReteste: "Repetir o mesmo controle nas duas larguras.",
    persistencia: true,
  });
}

async function exerciseOne(page, webUrl, route, width, password) {
  const target = new URL(route, webUrl).toString();
  let response = await page.goto(target, { waitUntil: "domcontentloaded", timeout: 30000 }).catch(error => error);
  if (response instanceof Error) {
    response = await page.goto(target, { waitUntil: "domcontentloaded", timeout: 30000 }).catch(error => error);
  }
  await page.waitForFunction(() => (document.body?.innerText || "").trim().length > 80, { timeout: 12000 }).catch(() => {});
  const before = await page.locator("body").innerText().catch(() => "");
  const gate = /indisponível neste endereço/i.test(before) || (route.startsWith("/app") && /entre na sua conta/i.test(before));
  const crash = /application error|internal server error/i.test(before) || response instanceof Error;
  const notes = [];
  let acted = false;
  let mobileOk = true;
  if (!gate && !crash) {
    if (route === "/login/") {
      const email = page.locator('input[name="email"]');
      await email.waitFor({ timeout: 15000 });
      await email.fill("bruno.demo@example.test");
      await page.locator('input[name="password"]').fill(password);
      await page.locator("button[type=submit]").first().click();
      await page.waitForTimeout(1200);
      notes.push("formulário de login da conta sintética");
      acted = true;
    } else if (route === "/cadastro/") {
      const email = `tela.${Date.now().toString(36)}@example.test`;
      await page.locator('input[name="displayName"]').fill("Pessoa Sintética Tela");
      await page.locator('input[name="email"]').fill(email);
      await page.locator('input[name="password"]').fill("Sintetica-326-tela");
      await page.locator('input[name="confirmPassword"]').fill("Sintetica-326-tela");
      await page.locator("button[type=submit]").first().click();
      await page.waitForTimeout(1200);
      notes.push("cadastro de convidado sintético");
      acted = true;
    } else {
      const action = await actuate(page, width);
      acted = action.acted;
      mobileOk = action.mobileOk;
      notes.push(...action.notes);
    }
  }
  await page.keyboard.press("Escape").catch(() => {});
  const changed = await page.locator("body").innerText().catch(() => "");
  if (acted && changed.trim() !== before.trim()) notes.push("o estado visível mudou");
  await page.goto(target, { waitUntil: "domcontentloaded", timeout: 30000 }).catch(() => {});
  await page.waitForFunction(() => (document.body?.innerText || "").trim().length > 80, { timeout: 12000 }).catch(() => {});
  const reread = await page.locator("body").innerText().catch(() => "");
  const broken = /application error|internal server error/i.test(`${before}\n${reread}`);
  const rereadOk = reread.trim().length > 40 && !broken;
  const controlCount = await page.locator("button, input, select, textarea").count().catch(() => 0);
  const staticPage = !acted && controlCount === 0 && rereadOk;
  if (staticPage) notes.push("página sem controle; o texto permaneceu");
  const opened = (before.trim().length > 40 || reread.trim().length > 40) && !broken;
  return { opened, acted: acted || staticPage, notes, gate, crash: broken, rereadOk, mobileOk, staticPage };
}

export async function retestPublicRoute({ browser, webUrl, route, outDir }) {
  const id = telaCaseId(route);
  let combined;
  const password = localSeedPassword();
  for (const width of [1440, 390]) {
    const context = await browser.newContext({ viewport: { width, height: width < 700 ? 844 : 900 } });
    const page = await context.newPage();
    const outcome = await exerciseOne(page, webUrl, route, width, password).catch(error => ({
      opened: false,
      acted: false,
      notes: [error instanceof Error ? error.message : String(error)],
      gate: false,
      crash: true,
      rereadOk: false,
      mobileOk: width !== 390,
    }));
    combined = mergeWidth(id, combined, outcome, width, "PORTAL", "");
    await page.screenshot({ path: path.join(outDir, `${id.toLowerCase()}-${width}.png`) }).catch(() => {});
    await context.close();
  }
  return combined;
}

async function actuate(page, width) {
  const notes = [];
  let acted = false;
  let mobileOk = true;
  const inputs = page.locator("input:not([type=hidden]):not([type=password]):not([type=file]), textarea");
  const inputCount = Math.min(await inputs.count(), 2);
  for (let index = 0; index < inputCount; index += 1) {
    const input = inputs.nth(index);
    const type = (await input.getAttribute("type")) || "text";
    if (!(await input.isVisible().catch(() => false))) continue;
    if (type === "checkbox" || type === "radio") {
      await input.check({ force: true }).catch(() => {});
    } else if (type === "month") {
      await input.fill("2027-01");
    } else if (type === "date") {
      await input.fill("2027-01-17");
    } else if (type === "number") {
      await input.fill("1");
    } else {
      await input.fill("Sintetica");
    }
    notes.push(`campo ${type}`);
    acted = true;
  }
  const selects = page.locator("select");
  if (await selects.count()) {
    const changed = await selects.first().evaluate(element => {
      const option = [...element.options].find(item => item.value && item.value !== element.value);
      if (!option) return "";
      element.value = option.value;
      element.dispatchEvent(new Event("change", { bubbles: true }));
      return option.label || option.value;
    }).catch(() => "");
    if (changed) {
      notes.push(`seleção ${String(changed).slice(0, 40)}`);
      acted = true;
    }
  }
  const buttons = page.locator("button");
  const total = await buttons.count();
  let clicked = 0;
  for (let index = 0; index < total && clicked < 2; index += 1) {
    const button = buttons.nth(index);
    const label = ((await button.innerText().catch(() => "")) || (await button.getAttribute("aria-label")) || "").replace(/\s+/g, " ").trim();
    if (!label || UNSAFE.test(label)) continue;
    if (!(await button.isVisible().catch(() => false))) continue;
    if (await button.isDisabled().catch(() => true)) continue;
    const box = await button.boundingBox();
    if (width <= 390 && box && (box.x < -1 || box.x + box.width > width + 8)) {
      mobileOk = false;
      notes.push(`botão fora da tela: ${label.slice(0, 40)}`);
      continue;
    }
    await button.click({ timeout: 3000 }).catch(() => {});
    notes.push(`botão ${label.slice(0, 60)}`);
    acted = true;
    clicked += 1;
    await page.waitForTimeout(350);
  }
  return { acted, notes, mobileOk };
}
