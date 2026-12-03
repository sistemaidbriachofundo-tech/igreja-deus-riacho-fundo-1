import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import path from "node:path";
import { callApi, judge, messageOf } from "./http-local.mjs";
import { INSCRICAO_COPY, julgarInscricao } from "./inscricao.mjs";
import { telaCaseId } from "./casos.mjs";

const SLUG_PATTERN = /^culto-tela-[a-f0-9]{4}$/;
const GUEST_PASSWORD = "Sintetica-326-reteste";

function excerpt(text) {
  return text.replace(/\s+/g, " ").trim().slice(0, 160);
}

async function readView(page, titleText) {
  const text = await page.locator("body").innerText().catch(() => "");
  const html = await page.content().catch(() => "");
  return {
    agenda: text.includes(INSCRICAO_COPY.agenda),
    title: text.includes(titleText),
    titleText: text.includes(titleText) ? titleText : "",
    loading: text.includes(INSCRICAO_COPY.loading),
    form: text.includes(INSCRICAO_COPY.formHeading) || html.includes('name="name"') || text.includes(INSCRICAO_COPY.confirm),
    payment: text.includes(INSCRICAO_COPY.payment) || text.includes("Pagar com Mercado Pago"),
    excerpt: excerpt(text),
    text,
  };
}

async function fits(locator, width) {
  const box = await locator.boundingBox().catch(() => null);
  if (!box) return false;
  return box.x >= -1 && box.x + box.width <= width + 8 && box.width > 0 && box.width <= width;
}

function readDatabase(databaseUrl, slug) {
  if (!SLUG_PATTERN.test(slug)) throw new Error("Slug sintético recusado.");
  const url = new URL(databaseUrl);
  const query = (sql) => execFileSync("psql", [
    "-h", url.hostname,
    "-p", url.port || "5432",
    "-U", decodeURIComponent(url.username),
    "-d", url.pathname.replace(/^\//, "").split("?")[0],
    "-tA",
    "-c", sql,
  ], {
    encoding: "utf8",
    env: { ...process.env, PGPASSWORD: decodeURIComponent(url.password) },
  }).trim();
  const statuses = query(`SELECT r.status::text FROM event_registrations r JOIN portal_events e ON e.id = r.event_id WHERE e.slug = '${slug}' ORDER BY r.created_at`);
  const intents = query(`SELECT count(*) FROM event_payment_intents i JOIN portal_events e ON e.id = i.event_id WHERE e.slug = '${slug}'`);
  const rows = statuses ? statuses.split("\n").map(item => item.trim()).filter(Boolean) : [];
  return {
    rows: rows.length,
    status: rows.length === 1 ? rows[0] : rows.join(","),
    paymentIntents: Number(intents),
  };
}

async function publishFreeEvent(api, token) {
  const slug = `culto-tela-${randomBytes(2).toString("hex")}`;
  const event = await callApi(api, "/events", {
    method: "POST",
    token,
    json: {
      name: "Culto sintético da tela",
      slug,
      startsAt: "2027-01-24T19:00:00.000Z",
      endsAt: "2027-01-24T21:00:00.000Z",
      description: "Evento fictício do reteste da inscrição.",
    },
  });
  const eventId = event.json?.id;
  const modality = eventId
    ? await callApi(api, `/events/${eventId}/modalities`, { method: "POST", token, json: { code: "GERAL", name: "Geral" } })
    : null;
  const lot = modality?.json?.id
    ? await callApi(api, `/events/${eventId}/lots`, {
      method: "POST",
      token,
      json: { code: "LIVRE", name: "Gratuito", modalityId: modality.json.id, priceCents: 0, capacity: 20, status: "OPEN" },
    })
    : null;
  const published = eventId
    ? await callApi(api, `/events/${eventId}/publish`, { method: "POST", token })
    : null;
  const visible = published?.status < 300
    ? await callApi(api, `/public/events/${slug}`, {})
    : null;
  return {
    slug,
    ok: visible?.status === 200 && visible.json?.name === "Culto sintético da tela",
    detail: `evento ${event.status}; publicação ${published?.status ?? "não"}; público ${visible?.status ?? "não"} ${messageOf(event)}`,
  };
}

async function openSettled(page, url, title, requests) {
  let hits = 0;
  const onRequest = (request) => {
    if (request.url().includes("/public/events/")) hits += 1;
  };
  if (requests) page.on("request", onRequest);
  const started = Date.now();
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.getByText(title).waitFor({ timeout: 60000 });
  await page.waitForTimeout(400);
  const view = await readView(page, title);
  view.ms = Date.now() - started;
  view.requests = hits;
  if (requests) page.off("request", onRequest);
  return view;
}

async function exerciseWidth(page, webUrl, width, slug, options) {
  const missingUrl = new URL("/eventos/inscricao/", webUrl).toString();
  const invalidUrl = new URL("/eventos/inscricao/?evento=Evento", webUrl).toString();
  const notes = [];
  let mobileOk = true;
  const missing = await openSettled(page, missingUrl, INSCRICAO_COPY.missingTitle, false);
  const agenda = page.getByRole("link", { name: INSCRICAO_COPY.agenda });
  if (width === 390 && !(await fits(agenda, 390))) {
    mobileOk = false;
    notes.push("Voltar à agenda fora da largura");
  }
  await page.screenshot({ path: path.join(options.outDir, `tela-eventos-inscricao-${width}.png`) }).catch(() => {});
  const invalid = await openSettled(page, invalidUrl, INSCRICAO_COPY.invalidTitle, true);
  if (width === 390) {
    await page.screenshot({ path: path.join(options.outDir, "tela-eventos-inscricao-invalido-390.png") }).catch(() => {});
  }
  const timeout = await exerciseTimeout(page, webUrl);
  await page.screenshot({ path: path.join(options.outDir, `tela-eventos-inscricao-timeout-${width}.png`) }).catch(() => {});
  if (width === 390) {
    const button = page.getByRole("button", { name: INSCRICAO_COPY.retry });
    if (!(await fits(button, 390))) {
      mobileOk = false;
      notes.push("Tentar novamente fora da largura");
    }
  }
  return { missing, invalid, timeout, mobileOk, notes };
}

async function exerciseTimeout(page, webUrl) {
  let hold = true;
  await page.route("**/public/events/evento-lento*", async (route) => {
    if (hold) await new Promise((resolve) => setTimeout(resolve, 12000));
    await route.fulfill({ status: 404, contentType: "application/json", body: "{}" }).catch(() => {});
  });
  const url = new URL("/eventos/inscricao/?evento=evento-lento", webUrl).toString();
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 45000 });
  const shown = await page.getByText(INSCRICAO_COPY.timeoutTitle).waitFor({ timeout: 15000 }).then(() => true).catch(() => false);
  const during = await readView(page, INSCRICAO_COPY.timeoutTitle);
  if (shown) await page.screenshot({ path: path.join(process.cwd(), "reports/evidence/tela-eventos-inscricao-timeout-antes.png") }).catch(() => {});
  hold = false;
  let changed = false;
  if (shown) {
    await page.getByRole("button", { name: INSCRICAO_COPY.retry }).click();
    changed = await page.getByText(INSCRICAO_COPY.invalidTitle).waitFor({ timeout: 8000 }).then(() => true).catch(() => false);
  }
  const after = await readView(page, INSCRICAO_COPY.invalidTitle);
  await page.unroute("**/public/events/evento-lento*").catch(() => {});
  return {
    shown,
    retry: shown,
    changed,
    form: during.form || after.form,
    payment: during.payment || after.payment,
    detail: shown
      ? (changed ? "o tempo esgotado apareceu e a nova tentativa trocou o aviso" : "o tempo esgotado apareceu e a nova tentativa não trocou o aviso")
      : `o tempo esgotado não apareceu; ${during.excerpt}`,
  };
}

async function exerciseValid(page, webUrl, slug, outDir) {
  const url = new URL(`/eventos/inscricao/?evento=${slug}`, webUrl).toString();
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 45000 });
  const event = await page.getByRole("heading", { name: "Culto sintético da tela" }).waitFor({ timeout: 20000 }).then(() => true).catch(() => false);
  const guestLink = await page.getByRole("link", { name: INSCRICAO_COPY.guest }).waitFor({ timeout: 15000 }).then(() => true).catch(() => false);
  const beforeForm = await readView(page, "Culto sintético da tela");
  await page.screenshot({ path: path.join(outDir, "tela-eventos-inscricao-valido-1440.png") }).catch(() => {});
  let returned = false;
  let confirmed = false;
  let qr = false;
  let payment = beforeForm.payment;
  if (guestLink) {
    await page.getByRole("link", { name: INSCRICAO_COPY.guest }).click();
    await page.getByRole("heading", { name: "Criar conta como convidado" }).waitFor({ timeout: 20000 });
    const email = `tela.reteste.${Date.now().toString(36)}@example.test`;
    await page.getByLabel("Nome", { exact: true }).fill("Pessoa Sintética Tela");
    await page.getByLabel("E-mail", { exact: true }).fill(email);
    await page.getByLabel("Senha", { exact: true }).fill(GUEST_PASSWORD);
    await page.getByLabel("Repita a senha", { exact: true }).fill(GUEST_PASSWORD);
    await page.getByRole("button", { name: "Criar conta e entrar" }).click();
    returned = await page.getByRole("heading", { name: "Culto sintético da tela" }).waitFor({ timeout: 20000 }).then(() => true).catch(() => false);
    if (returned) {
      await page.getByRole("button", { name: INSCRICAO_COPY.confirm }).waitFor({ timeout: 20000 });
      await page.locator("select").nth(0).selectOption({ label: "Geral" });
      await page.locator("select").nth(1).waitFor({ timeout: 8000 });
      await page.locator("select").nth(1).selectOption({ index: 1 });
      await page.getByRole("button", { name: INSCRICAO_COPY.confirm }).click();
      confirmed = await page.getByText(INSCRICAO_COPY.confirmed).waitFor({ timeout: 20000 }).then(() => true).catch(() => false);
      qr = await page.getByRole("img", { name: "QR para o check-in do evento" }).waitFor({ timeout: 15000 }).then(() => true).catch(() => false);
      const after = await readView(page, INSCRICAO_COPY.confirmed);
      payment = payment || after.payment;
      await page.screenshot({ path: path.join(outDir, "tela-eventos-inscricao-qr-1440.png") }).catch(() => {});
    }
  }
  const detail = [
    event ? "evento carregado" : "evento ausente",
    guestLink ? "link de convidado" : "sem link de convidado",
    returned ? "voltou ao evento" : "não voltou ao evento",
    confirmed ? "confirmação visível" : "sem confirmação",
    qr ? "QR visível" : "sem QR",
  ].join("; ");
  return { event, guestLink, returned, confirmed, qr, payment, detail };
}

export async function runInscricaoCase({ browser, webUrl, api, staffToken, databaseUrl, outDir }) {
  const id = telaCaseId("/eventos/inscricao/");
  const obs = { missing: {}, invalid: {}, timeout: null, valid: null, mobileOk: false, mobileDetail: "sem medida" };
  const notes = [];
  try {
    if (!staffToken) throw new Error("Sem sessão de quem publica evento.");
    const event = await publishFreeEvent(api, staffToken);
    notes.push(event.detail);
    if (!event.ok) throw new Error(event.detail);
    for (const width of [1440, 390]) {
      const context = await browser.newContext({ viewport: { width, height: width < 700 ? 844 : 900 } });
      const page = await context.newPage();
      try {
        const result = await exerciseWidth(page, webUrl, width, event.slug, { outDir });
        obs.missing[width] = result.missing;
        obs.invalid[width] = result.invalid;
        obs.timeout = obs.timeout ? {
          shown: obs.timeout.shown && result.timeout.shown,
          retry: obs.timeout.retry && result.timeout.retry,
          changed: obs.timeout.changed && result.timeout.changed,
          form: obs.timeout.form || result.timeout.form,
          payment: obs.timeout.payment || result.timeout.payment,
          detail: `${obs.timeout.detail}; ${width}px ${result.timeout.detail}`,
        } : result.timeout;
        if (width === 390) {
          obs.mobileOk = result.mobileOk && result.missing.agenda;
          obs.mobileDetail = result.notes.join("; ") || "Voltar à agenda dentro da largura";
        }
        notes.push(...result.notes);
      } finally {
        await page.unrouteAll({ behavior: "ignoreErrors" }).catch(() => {});
        await Promise.race([context.close(), new Promise(resolve => setTimeout(resolve, 3000))]);
      }
    }
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    try {
      obs.valid = await exerciseValid(page, webUrl, event.slug, outDir);
      if (databaseUrl && obs.valid.confirmed) {
        const stored = readDatabase(databaseUrl, event.slug);
        obs.valid.status = stored.status;
        obs.valid.paymentIntents = stored.paymentIntents;
        obs.valid.rows = stored.rows;
      }
    } finally {
      await Promise.race([context.close(), new Promise(resolve => setTimeout(resolve, 3000))]);
    }
  } catch (error) {
    notes.push(error instanceof Error ? error.message : String(error));
    obs.valid = obs.valid ?? { detail: notes.at(-1) };
  }
  const checks = julgarInscricao(obs);
  return judge(id, checks, {
    obtido: checks.every((item) => item.ok)
      ? "Sem slug e com slug inválido, 1440 e 390 mostram Voltar à agenda, sem formulário e sem Carregando evento. A consulta lenta mostrou o tempo esgotado e a nova tentativa trocou o estado. O convidado sintético voltou ao evento, confirmou a inscrição gratuita, viu o QR, e o Postgres releu CONFIRMED sem intenção de pagamento."
      : notes.join("; ").slice(0, 240) || "A inscrição não cumpriu o estado útil.",
    etapaApiBanco: "Chromium local, API em 127.0.0.1 e releitura de event_registrations e event_payment_intents no Postgres descartável. A captura não é o veredito.",
    correcaoReteste: "Repetir sem slug, slug inválido, consulta lenta e slug válido nas duas larguras.",
    persistencia: true,
  });
}
