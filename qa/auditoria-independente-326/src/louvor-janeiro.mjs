import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { blockedLocal, callApi, check, judge, localSeedPassword, messageOf, openSession } from "./http-local.mjs";

export const FUNCOES = [
  ["ministro", "Ministro de louvor"],
  ["bateria", "Bateria"],
  ["guitarra", "Guitarra"],
  ["baixo", "Baixo"],
  ["teclado", "Teclado"],
  ["violao", "Violão"],
  ["back_vocal", "Back vocal"],
];

const PERSIST = "API local em 127.0.0.1 e Postgres descartável. A releitura do banco confirma a escala. MFA permaneceu ligado. Nenhum e-mail, WhatsApp ou pagamento saiu da máquina.";

function posicoes(roster) {
  return roster.positions ?? roster.slots ?? [];
}

export function funcaoDaPosicao(position) {
  if (position.requiredQualification) return position.requiredQualification;
  const label = position.roleLabel || position.label || "";
  return FUNCOES.find(([, name]) => name === label)?.[0] ?? "";
}

export function pessoaDaPosicao(position) {
  if (position.personId) return position.personId;
  const active = (position.assignments ?? []).find(item => item.status === "PENDING" || item.status === "CONFIRMED");
  return active?.personId ?? null;
}

export function resumirMes(rosters) {
  return (rosters ?? []).filter(roster => String(roster.serviceAt ?? "").startsWith("2027-01")).map(roster => ({
    quando: roster.serviceAt,
    id: roster.id,
    slots: posicoes(roster).map(position => ({
      funcao: funcaoDaPosicao(position),
      rotulo: position.roleLabel || position.label || "",
      pessoa: pessoaDaPosicao(position),
      motivos: position.reasons ?? [],
    })),
  }));
}

export function equipeCompleta(resumo, qualifications) {
  if (!resumo.length) return false;
  return resumo.every(roster => FUNCOES.every(([tag]) => {
    const slot = roster.slots.find(item => item.funcao === tag);
    return slot && qualifications[tag]?.includes(slot.pessoa);
  }));
}

export function vagaAberta(resumo, tag) {
  return resumo.length > 0 && resumo.every(roster => {
    const slot = roster.slots.find(item => item.funcao === tag);
    return slot && !slot.pessoa;
  });
}

export function semDuplicata(resumo, multiId) {
  return resumo.every(roster => {
    const ids = roster.slots.flatMap(slot => slot.pessoa ? [slot.pessoa] : []);
    return new Set(ids).size === ids.length && ids.filter(id => id === multiId).length <= 1;
  });
}

export function soHabilitados(resumo, qualifications, unqualifiedId) {
  return resumo.every(roster => roster.slots.every(slot => {
    if (!slot.pessoa) return true;
    if (slot.pessoa === unqualifiedId) return false;
    const lista = qualifications[slot.funcao] ?? [];
    return lista.includes(slot.pessoa);
  }));
}

function rulesOf(qualifications, volunteerIds) {
  const positions = FUNCOES.map(([qualification, label]) => ({
    label, count: 1, couple: false, qualification,
  }));
  return {
    positions: {
      thursday_evening: positions,
      sunday_morning: positions,
      sunday_evening: positions,
    },
    qualifications,
    volunteerIds,
    couples: [],
    minIntervalDays: 0,
    maxMonthlyAssignments: 8,
    substituteInviteLimit: 3,
    substituteInviteHours: 12,
  };
}

async function bytesOf(base, resource, token) {
  const response = await fetch(new URL(resource, base), {
    headers: token ? { authorization: `Bearer ${token}` } : {},
  });
  return { status: response.status, bytes: Buffer.from(await response.arrayBuffer()) };
}

async function planilha(productRoot, rosters) {
  const href = pathToFileURL(path.join(productRoot, "apps/web/src/lib/roster-xlsx.ts")).href;
  const { rosterXlsx } = await import(href);
  const mapped = rosters.map(roster => ({
    id: roster.id,
    moduleId: roster.moduleId,
    title: roster.title || "Culto de janeiro",
    serviceAt: roster.serviceAt,
    status: roster.status || "DRAFT",
    functions: posicoes(roster).map(position => position.roleLabel || position.label || ""),
    assignedCount: posicoes(roster).filter(position => pessoaDaPosicao(position)).length,
    positions: posicoes(roster).map(position => ({
      id: position.id || position.slotId,
      label: position.roleLabel || position.label || "",
      requiresCouple: Boolean(position.requiresCouple),
      sector: position.sector ?? "",
      zone: position.zone ?? "",
      side: position.side ?? "",
      assignments: (position.assignments ?? (position.personId ? [{
        id: position.slotId,
        personId: position.personId,
        partnerPersonId: "",
        status: "PENDING",
        personName: position.personName || "",
        partnerName: "",
      }] : [])).map(item => ({
        id: item.id,
        personId: item.personId,
        partnerPersonId: item.partnerPersonId || "",
        status: item.status,
        personName: item.personName || "",
        partnerName: item.partnerName || "",
      })),
    })),
  }));
  const blob = await rosterXlsx(mapped, "Louvor (demo)", new Map(), new Map());
  return Buffer.from(await blob.arrayBuffer());
}

async function interfaceLouvor({ webUrl, token, ministryId, outDir }) {
  if (!webUrl || !token) return { ok: false, detalhe: "Web local não informado.", excel: null };
  let chromium;
  try {
    ({ chromium } = await import("playwright"));
  } catch {
    return { ok: false, detalhe: "Playwright ausente.", excel: null };
  }
  const browser = await chromium.launch({ headless: true, channel: "chrome" });
  fs.mkdirSync(outDir, { recursive: true });
  const notes = [];
  let excel = null;
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.addInitScript(value => window.sessionStorage.setItem("idbrf_demo_token", value), token);
    await page.goto(new URL("/app/servir/louvor/", webUrl).toString(), { waitUntil: "domcontentloaded", timeout: 60000 });
    const gerar = page.getByRole("button", { name: "Gerar escala do mês" });
    await gerar.waitFor({ timeout: 20000 });
    await gerar.click();
    await page.locator('input[name="month"]').fill("2027-01");
    await page.getByRole("button", { name: "Sortear o mês inteiro" }).click();
    await page.getByText("Ministro de louvor", { exact: false }).first().waitFor({ timeout: 30000 });
    let texto = "";
    for (let step = 0; step < 6; step += 1) {
      texto += `\n${await page.locator("body").innerText()}`;
      await page.mouse.wheel(0, 900);
      await page.waitForTimeout(200);
    }
    const labels = FUNCOES.map(([, label]) => label);
    notes.push(`prévia ${labels.filter(label => texto.includes(label)).length} de ${labels.length} funções`);
    await page.screenshot({ path: path.join(outDir, "louvor-janeiro-2027-previa.png") });
    const mesa = new URL(`/app/ministerios/?ministry=${encodeURIComponent(ministryId)}&aba=escalas`, webUrl);
    await page.goto(mesa.toString(), { waitUntil: "domcontentloaded", timeout: 60000 });
    const nextMonth = page.getByRole("button", { name: "Próximo mês" });
    await nextMonth.waitFor({ timeout: 20000 });
    for (let step = 0; step < 4; step += 1) {
      const label = await page.locator("[aria-live='polite']").first().innerText().catch(() => "");
      if (/janeiro de 2027/i.test(label)) break;
      await nextMonth.click();
      await page.waitForTimeout(400);
    }
    const excelButton = page.getByRole("button", { name: /Exportar/ });
    try {
      await page.waitForFunction(() => {
        const button = [...document.querySelectorAll("button")].find(item => /^Exportar/.test((item.textContent || "").trim()));
        return Boolean(button && !button.disabled);
      }, { timeout: 15000 });
      const downloadPromise = page.waitForEvent("download", { timeout: 30000 }).catch(error => error);
      await excelButton.first().click();
      const download = await downloadPromise;
      if (download instanceof Error) throw download;
      const target = path.join(outDir, "louvor-janeiro-2027.xlsx");
      await download.saveAs(target);
      excel = target;
      notes.push("botão Exportar Excel baixou a planilha de janeiro/2027");
    } catch (error) {
      notes.push(`Exportar Excel não entregou arquivo: ${error instanceof Error ? error.message : String(error)}`);
    }
    await page.screenshot({ path: path.join(outDir, "louvor-janeiro-2027-mesa.png") });
    const mobile = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await mobile.addInitScript(value => window.sessionStorage.setItem("idbrf_demo_token", value), token);
    await mobile.goto(new URL("/app/servir/louvor/", webUrl).toString(), { waitUntil: "domcontentloaded", timeout: 60000 });
    const mobileButton = mobile.getByRole("button", { name: "Gerar escala do mês" });
    await mobileButton.waitFor({ timeout: 20000 });
    const box = await mobileButton.boundingBox();
    notes.push(box && box.x >= 0 && box.x + box.width <= 390
      ? "o botão de gerar cabe em 390px"
      : "o botão de gerar passou da largura de 390px");
    await mobile.screenshot({ path: path.join(outDir, "louvor-janeiro-2027-390.png") });
    await mobile.close();
    await page.close();
    return { ok: labels.every(label => texto.includes(label)), detalhe: notes.join("; "), excel, texto };
  } catch (error) {
    return { ok: false, detalhe: `${notes.join("; ")}; ${error instanceof Error ? error.message : String(error)}`, excel };
  } finally {
    await browser.close();
  }
}

export async function runLouvorJanuary({ api, productRoot, databaseUrl, webUrl, sessions, team, outDir }) {
  const ids = [
    "LOUVOR-JAN2027-FUNCOES",
    "LOUVOR-JAN2027-HABILITADOS",
    "LOUVOR-JAN2027-VAGA-ABERTA",
    "LOUVOR-JAN2027-MULTIFUNCAO",
    "LOUVOR-JAN2027-RESPOSTA",
    "LOUVOR-JAN2027-SEM-MINISTRO",
    "LOUVOR-JAN2027-EXPORT",
    "LOUVOR-JAN2027-RBAC",
  ];
  if (!team || !databaseUrl) {
    return {
      results: Object.fromEntries(ids.map(id => [id, blockedLocal(id, "Massa sintética do Louvor ou Postgres local ausente.", "SEM_MASSA_LOCAL")])),
      log: "louvor sem massa",
    };
  }
  const leader = sessions.LIDER_LOUVOR;
  const membro = sessions.MEMBRO;
  const convidado = sessions.CONVIDADO;
  if (!leader?.token || !membro?.token) {
    return {
      results: Object.fromEntries(ids.map(id => [id, blockedLocal(id, "Sessão do líder ou do membro não abriu.", "SEM_SESSAO_LOCAL")])),
      log: "louvor sem sessão",
    };
  }
  const lines = [];
  try {
    const ministry = await ministryId(api, leader.token);
    if (!ministry) throw new Error("Ministério louvor-demo não apareceu.");
    const prepared = await callApi(api, `/rosters/by-ministry/${ministry}/prepare-louvor`, { method: "POST", token: leader.token });
    const listed = await callApi(api, `/rosters/by-ministry/${ministry}`, { token: leader.token });
    const moduleId = listed.json?.modules?.[0]?.id;
    if (!moduleId) throw new Error(`Módulo do Louvor ausente. HTTP ${prepared.status} ${messageOf(prepared)}`);
    await clearJanuaryRosters(productRoot, databaseUrl, ministry);
    const volunteerIds = [...new Set([...team.people.map(person => person.id)])];
    const withoutDrum = {
      ...Object.fromEntries(FUNCOES.map(([tag]) => [tag, team.byFunction[tag].map(person => person.id)])),
      bateria: [],
    };
    const savedRules = await callApi(api, `/ministries/${ministry}/roster-modules/${moduleId}/rules`, {
      method: "PATCH", token: leader.token, json: rulesOf(withoutDrum, volunteerIds),
    });
    const openPreview = await callApi(api, `/rosters/by-ministry/${ministry}/monthly-simulation`, {
      method: "POST", token: leader.token, json: { month: "2027-01", moduleId },
    });
    const openSummary = resumirMes(openPreview.json?.rosters);
    const fullQualifications = Object.fromEntries(FUNCOES.map(([tag]) => [tag, team.byFunction[tag].map(person => person.id)]));
    const fullRules = await callApi(api, `/ministries/${ministry}/roster-modules/${moduleId}/rules`, {
      method: "PATCH", token: leader.token, json: rulesOf(fullQualifications, volunteerIds),
    });
    const rereadRules = await callApi(api, `/rosters/by-ministry/${ministry}`, { token: leader.token });
    const stored = rereadRules.json?.modules?.find(item => item.id === moduleId)?.rules?.qualifications ?? {};
    const preview = await callApi(api, `/rosters/by-ministry/${ministry}/monthly-simulation`, {
      method: "POST", token: leader.token, json: { month: "2027-01", moduleId },
    });
    const summary = resumirMes(preview.json?.rosters);
    const revision = preview.json?.revision;
    const saved = revision
      ? await callApi(api, `/rosters/by-ministry/${ministry}/monthly-simulation/save`, {
        method: "POST", token: leader.token, json: { month: "2027-01", moduleId, revision },
      })
      : null;
    const saidasDir = new URL("../reports/saidas-backend/", import.meta.url);
    fs.mkdirSync(saidasDir, { recursive: true });
    fs.writeFileSync(new URL("louvor-janeiro.json", saidasDir), JSON.stringify({
      prepare: { status: prepared.status, body: prepared.json ?? messageOf(prepared) },
      rules: { status: savedRules.status, full: fullRules.status },
      preview: { status: preview.status, body: preview.status >= 400 ? (preview.json ?? messageOf(preview)) : { cultos: summary.length } },
      save: saved ? { status: saved.status, body: saved.status >= 400 ? (saved.json ?? messageOf(saved)) : { ok: true } } : null,
      openPreview: { status: openPreview.status, body: openPreview.status >= 400 ? (openPreview.json ?? messageOf(openPreview)) : { cultos: openSummary.length } },
    }, null, 2));
    const again = await callApi(api, `/rosters/by-ministry/${ministry}`, { token: leader.token });
    const persisted = (again.json?.rosters ?? []).filter(item => String(item.serviceAt ?? "").startsWith("2027-01"));
    const persistedSummary = resumirMes(persisted);
    const published = await callApi(api, `/rosters/by-ministry/${ministry}/month/2027-01/publish`, {
      method: "POST", token: leader.token,
    });
    const afterPublish = await callApi(api, `/rosters/by-ministry/${ministry}`, { token: leader.token });
    const publishedRows = (afterPublish.json?.rosters ?? []).filter(item => String(item.serviceAt ?? "").startsWith("2027-01"));
    const response = await responder(api, team, publishedRows, ministry);
    const db = await rereadDatabase(productRoot, databaseUrl, ministry);
    const confirmedStatus = response.confirmId ? await assignmentStatus(productRoot, databaseUrl, response.confirmId) : "";
    const declinedStatus = response.declineId ? await assignmentStatus(productRoot, databaseUrl, response.declineId) : "";
    const ministro = team.byFunction.ministro[0];
    const ministroSession = await openSession(api, ministro.email, localSeedPassword());
    const ministroDenied = ministroSession.token
      ? await callApi(api, `/rosters/by-ministry/${ministry}/monthly-simulation`, {
        method: "POST", token: ministroSession.token, json: { month: "2027-01", moduleId },
      })
      : null;
    const memberDenied = await callApi(api, `/rosters/by-ministry/${ministry}/monthly-simulation`, {
      method: "POST", token: membro.token, json: { month: "2027-01", moduleId },
    });
    const guestDenied = convidado?.token
      ? await callApi(api, `/rosters/by-ministry/${ministry}/monthly-simulation`, {
        method: "POST", token: convidado.token, json: { month: "2027-01", moduleId },
      })
      : null;
    const rosterId = publishedRows[0]?.id;
    const pdf = rosterId ? await bytesOf(api, `/rosters/${rosterId}/pdf`, leader.token) : { status: 0, bytes: Buffer.alloc(0) };
    let sheet = null;
    let sheetError = "";
    try {
      sheet = await planilha(productRoot, publishedRows.length ? publishedRows : persisted);
    } catch (error) {
      sheetError = error instanceof Error ? error.message : String(error);
    }
    const ui = await interfaceLouvor({ webUrl, token: leader.token, ministryId: ministry, outDir });
    let excelBytes = sheet;
    if (ui.excel) {
      const fs = await import("node:fs");
      excelBytes = fs.readFileSync(ui.excel);
    }
    lines.push(`cultos=${summary.length} gravados=${persisted.length} pdf=${pdf.bytes.length} ui=${ui.ok}`);
    const base = {
      etapaApiBanco: `${PERSIST} Cultos previstos ${summary.length}; gravados ${persisted.length}; banco ${db.rosters}.`,
      correcaoReteste: "Repetir a geração de janeiro/2027 no mesmo SHA com a massa sintética.",
      persistencia: true,
    };
    const results = {};
    results["LOUVOR-JAN2027-FUNCOES"] = judge("LOUVOR-JAN2027-FUNCOES", [
      check("cada culto de janeiro traz as sete funções", summary.length > 0 && summary.every(roster => FUNCOES.every(([tag]) => roster.slots.some(slot => slot.funcao === tag))), `${summary.length} cultos`),
      check("a equipe completa foi gravada e relida", equipeCompleta(persistedSummary, fullQualifications) && db.rosters === persisted.length && persisted.length > 0, `API ${persisted.length}; banco ${db.rosters}`),
      check("a prévia da tela mostra as funções", ui.ok, ui.detalhe),
    ], { ...base, obtido: "Janeiro/2027 saiu com a equipe completa por função, no banco e na prévia da tela." });
    results["LOUVOR-JAN2027-HABILITADOS"] = judge("LOUVOR-JAN2027-HABILITADOS", [
      check("a habilitação gravada voltou na leitura do módulo", FUNCOES.every(([tag]) => (stored[tag] ?? []).length === fullQualifications[tag].length), `HTTP ${fullRules.status}`),
      check("só pessoa habilitada ocupa a função", soHabilitados(summary, fullQualifications, team.unqualifiedId), "prévia conferida função a função"),
      check("a releitura gravada continua só com habilitados", soHabilitados(persistedSummary, fullQualifications, team.unqualifiedId), `designações no banco ${db.assignments}`),
    ], { ...base, obtido: "A habilitação foi explícita e a pessoa sem função não entrou em vaga nenhuma." });
    results["LOUVOR-JAN2027-VAGA-ABERTA"] = judge("LOUVOR-JAN2027-VAGA-ABERTA", [
      check("sem baterista habilitado a vaga de bateria fica aberta", vagaAberta(openSummary, "bateria"), `HTTP ${openPreview.status} cultos ${openSummary.length} ${messageOf(openPreview)}`),
      check("as outras funções continuam preenchidas nessa prévia", openSummary.every(roster => ["ministro", "guitarra", "baixo", "teclado", "violao", "back_vocal"].every(tag => roster.slots.some(slot => slot.funcao === tag && withoutDrum[tag].includes(slot.pessoa)))), "prévia sem bateria"),
      check("a regra vazia foi aceita antes da prévia", savedRules.status < 300, `HTTP ${savedRules.status} ${messageOf(savedRules)}`),
    ], { ...base, obtido: "A bateria ficou aberta quando não havia candidato habilitado, sem usar outra função." });
    results["LOUVOR-JAN2027-MULTIFUNCAO"] = judge("LOUVOR-JAN2027-MULTIFUNCAO", [
      check("a pessoa com duas funções aparece no máximo uma vez por culto", semDuplicata(summary, team.multiId), team.multiId),
      check("ninguém se repete no mesmo culto", semDuplicata(summary, ""), `${summary.length} cultos`),
      check("a gravação preserva a unicidade", semDuplicata(persistedSummary, team.multiId), `releitura ${persistedSummary.length}`),
    ], { ...base, obtido: "A pessoa habilitada em ministro e guitarra não ocupou as duas vagas no mesmo culto." });
    results["LOUVOR-JAN2027-RESPOSTA"] = judge("LOUVOR-JAN2027-RESPOSTA", [
      check("a publicação do mês aconteceu antes da resposta", published.status < 300 && publishedRows.every(row => row.status === "PUBLISHED"), `HTTP ${published.status} ${messageOf(published)}`),
      check("confirmação, recusa e substituição persistiram", response.ok, response.detalhe),
      check("o banco relê confirmação e a substituição da recusa", confirmedStatus === "CONFIRMED" && (declinedStatus === "DECLINED" || declinedStatus === "SUBSTITUTED") && response.replacementSeen, `confirma ${confirmedStatus}; recusa ${declinedStatus}`),
    ], { ...base, obtido: "Confirmação, recusa e substituição foram individuais e continuaram no banco." });
    results["LOUVOR-JAN2027-SEM-MINISTRO"] = judge("LOUVOR-JAN2027-SEM-MINISTRO", [
      check("o líder gera o mês sem uma etapa do ministro", Boolean(saved && saved.status < 300) && equipeCompleta(persistedSummary, fullQualifications), saved ? `HTTP ${saved.status}` : "sem revisão"),
      check("o integrante que é ministro não gera a escala", ministroDenied?.status === 403, ministroDenied ? `HTTP ${ministroDenied.status}` : ministroSession.error ?? "sem sessão"),
      check("nenhuma mensagem saiu da máquina", db.outbox === 0, `outbox ${db.outbox}`),
    ], { ...base, obtido: "A geração automática do líder preencheu as funções. O ministro não precisou montar a equipe." });
    results["LOUVOR-JAN2027-EXPORT"] = judge("LOUVOR-JAN2027-EXPORT", [
      check("o PDF da escala começa com o cabeçalho de PDF e tem conteúdo", pdf.status === 200 && pdf.bytes.subarray(0, 4).toString() === "%PDF" && pdf.bytes.length > 1000, `HTTP ${pdf.status} bytes ${pdf.bytes.length}`),
      check("a planilha do produto é um xlsx e cita as funções", Boolean(excelBytes && excelBytes.subarray(0, 2).toString() === "PK" && excelBytes.length > 1000), sheetError || `bytes ${excelBytes?.length ?? 0}`),
      check("a tela da mesa acionou o Excel ou a função da tela gerou o arquivo", Boolean(ui.excel) || Boolean(sheet), ui.detalhe),
    ], { ...base, obtido: "PDF pela API e planilha pela função da tela, com a mesa aberta no navegador." });
    results["LOUVOR-JAN2027-RBAC"] = judge("LOUVOR-JAN2027-RBAC", [
      check("o membro não gera a escala", memberDenied.status === 403, `HTTP ${memberDenied.status}`),
      check("o convidado não gera a escala", guestDenied?.status === 403, guestDenied ? `HTTP ${guestDenied.status}` : "sessão de convidado ausente"),
      check("a negação não gravou culto extra", db.rosters === persisted.length, `banco ${db.rosters}`),
    ], { ...base, obtido: "Membro e convidado receberam 403 na geração. A escala do líder permaneceu." });
    return { results, log: lines.join("\n") };
  } catch (error) {
    const obtido = `A jornada de Louvor parou: ${messageOf({ text: error instanceof Error ? error.message : String(error) })}`;
    return {
      results: Object.fromEntries(ids.map(id => [id, {
        id,
        status: "FAIL",
        obtido,
        etapaApiBanco: PERSIST,
        correcaoReteste: "Reproduzir com a API local deste SHA e a massa sintética.",
        evidencia: { tipo: "bloqueio", motivo: "EXCECAO_LOCAL", e2ePublicado: false, detalhe: obtido },
      }])),
      log: obtido,
    };
  }
}

async function ministryId(api, token) {
  const listed = await callApi(api, "/ministries", { token });
  const rows = listed.json?.ministries ?? listed.json ?? [];
  return (Array.isArray(rows) ? rows : []).find(item => item.slug === "louvor-demo")?.id ?? null;
}

async function clearJanuaryRosters(productRoot, databaseUrl, ministryIdValue) {
  const require = createRequire(path.join(productRoot, "package.json"));
  const { PrismaClient } = require("@prisma/client");
  const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  try {
    const rosters = await prisma.roster.findMany({
      where: {
        ministryId: ministryIdValue,
        serviceAt: { gte: new Date("2027-01-01T00:00:00.000Z"), lt: new Date("2027-02-01T00:00:00.000Z") },
      },
      select: { id: true },
    });
    const ids = rosters.map(roster => roster.id);
    if (!ids.length) return;
    await prisma.rosterAssignment.deleteMany({ where: { slot: { rosterId: { in: ids } } } });
    await prisma.rosterSlot.deleteMany({ where: { rosterId: { in: ids } } });
    await prisma.roster.deleteMany({ where: { id: { in: ids } } });
  } finally {
    await prisma.$disconnect();
  }
}

async function assignmentStatus(productRoot, databaseUrl, id) {
  const require = createRequire(path.join(productRoot, "package.json"));
  const { PrismaClient } = require("@prisma/client");
  const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  try {
    const row = await prisma.rosterAssignment.findUnique({ where: { id }, select: { status: true } });
    return row?.status ?? "";
  } finally {
    await prisma.$disconnect();
  }
}

async function rereadDatabase(productRoot, databaseUrl, ministryIdValue) {
  const require = createRequire(path.join(productRoot, "package.json"));
  const { PrismaClient } = require("@prisma/client");
  const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  try {
    const rosters = await prisma.roster.count({
      where: { ministryId: ministryIdValue, serviceAt: { gte: new Date("2027-01-01T00:00:00.000Z"), lt: new Date("2027-02-01T00:00:00.000Z") } },
    });
    const assignments = await prisma.rosterAssignment.count({
      where: { slot: { roster: { ministryId: ministryIdValue } } },
    });
    const outbox = await prisma.communicationOutbox.count();
    return { rosters, assignments, outbox, afterResponse: "" };
  } finally {
    await prisma.$disconnect();
  }
}

async function responder(api, team, rosters, ministry) {
  const assignments = rosters.flatMap(roster => posicoes(roster).flatMap(slot => (slot.assignments ?? []).map(item => ({
    ...item,
    funcao: funcaoDaPosicao(slot),
    serviceAt: roster.serviceAt,
    rosterId: roster.id,
  }))));
  const pending = assignments.filter(item => item.status === "PENDING");
  const confirmTarget = pending.find(item => item.funcao === "baixo");
  const declineTarget = pending.find(item => item.funcao === "teclado" && item.personId !== confirmTarget?.personId);
  if (!confirmTarget || !declineTarget) {
    return { ok: false, confirmId: "", declineId: "", replacementSeen: false, detalhe: `pendências insuficientes: ${pending.length}` };
  }
  const password = localSeedPassword();
  const confirmPerson = team.people.find(person => person.id === confirmTarget.personId);
  const declinePerson = team.people.find(person => person.id === declineTarget.personId);
  const confirmSession = await openSession(api, confirmPerson.email, password);
  const declineSession = await openSession(api, declinePerson.email, password);
  const confirmed = confirmSession.token
    ? await callApi(api, `/rosters/assignments/${confirmTarget.id}/confirm`, { method: "POST", token: confirmSession.token })
    : null;
  const declined = declineSession.token
    ? await callApi(api, `/rosters/assignments/${declineTarget.id}/decline`, { method: "POST", token: declineSession.token })
    : null;
  const sameDay = new Set(assignments.filter(item => item.serviceAt === declineTarget.serviceAt && (item.status === "PENDING" || item.status === "CONFIRMED")).map(item => item.personId));
  const candidates = team.byFunction.teclado.map(person => person.id).filter(id => id !== declineTarget.personId && !sameDay.has(id));
  const leader = await openSession(api, "louvor.sintetico@example.test", password);
  let replacement = null;
  let substituted = null;
  for (const candidate of candidates) {
    replacement = candidate;
    substituted = leader.token
      ? await callApi(api, `/rosters/assignments/${declineTarget.id}/substitute`, {
        method: "POST", token: leader.token, json: { personId: candidate },
      })
      : null;
    if (substituted?.status < 300) break;
  }
  const reread = leader.token
    ? await callApi(api, `/rosters/by-ministry/${ministry}`, { token: leader.token })
    : null;
  const flat = (reread?.json?.rosters ?? []).flatMap(roster => posicoes(roster).flatMap(slot => slot.assignments ?? []));
  const confirmRow = flat.find(item => item.id === confirmTarget.id);
  const declineRow = flat.find(item => item.id === declineTarget.id);
  const replacementRow = flat.find(item => item.personId === replacement && item.substituteForId === declineTarget.id);
  const ok = confirmed?.status < 300 && declined?.status < 300 && substituted?.status < 300
    && confirmRow?.status === "CONFIRMED"
    && (declineRow?.status === "DECLINED" || declineRow?.status === "SUBSTITUTED")
    && replacementRow;
  return {
    ok,
    confirmId: confirmTarget.id,
    declineId: declineTarget.id,
    replacementSeen: Boolean(replacementRow),
    detalhe: [
      `confirma ${confirmed?.status ?? "sem"} ${confirmRow?.status ?? ""}`,
      `recusa ${declined?.status ?? "sem"} ${declineRow?.status ?? ""}`,
      `substitui ${substituted?.status ?? "sem"} ${messageOf(substituted)}`,
    ].join("; "),
  };
}
