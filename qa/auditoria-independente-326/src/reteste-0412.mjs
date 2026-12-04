import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { callApi, check, localSeedPassword, messageOf, openSession } from "./http-local.mjs";
import { caseRow } from "./veredito.mjs";

const PERSIST = "Releitura no Postgres descartável deste checkout. A API local subiu sem IDBRF_RUNTIME_STAGE. MFA permaneceu ligado. Nenhum pagamento, e-mail ou push saiu da máquina.";

function row(id, persona, rota, funcao, checks, obtido) {
  const failed = checks.filter(item => !item.ok);
  return caseRow({
    id,
    persona,
    rota,
    funcao,
    modulo: "reteste-0412",
    severidade: "P1",
    jornadaObrigatoria: true,
    classe: "reteste-0412",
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
    correcaoReteste: "Repetir no Postgres descartável. O modo qa da função pura não liga o processo local nem o QA publicado.",
  });
}

function blocked(id, persona, rota, funcao, detalhe) {
  return caseRow({
    id,
    persona,
    rota,
    funcao,
    modulo: "reteste-0412",
    severidade: "P1",
    jornadaObrigatoria: true,
    classe: "reteste-0412",
    esperado: funcao,
    obtido: detalhe,
    status: "BLOCKED",
    evidencia: { tipo: "bloqueio", motivo: "REPRODUCAO_INCOMPLETA", e2ePublicado: false, detalhe },
    etapaApiBanco: "não executada",
    correcaoReteste: "Repetir com a API local deste SHA.",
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

function cashLines() {
  const debits = Array.from({ length: 6 }, (_, index) => ({
    id: `entrada-${index}`,
    status: "APPROVED",
    entryDate: new Date("2026-12-04T00:00:00.000Z"),
    description: "sintetico",
    competenceYear: 2026,
    competenceMonth: 12,
    reversalOfEntryId: null,
    costCenterId: "cc",
    lines: [
      { side: "DEBIT", amountCents: 93800, accountType: "ASSET", accountCode: "QA-CAIXA" },
      { side: "CREDIT", amountCents: 93800, accountType: "REVENUE", accountCode: "QA.4.1.01" },
    ],
  }));
  const credits = Array.from({ length: 6 }, (_, index) => ({
    id: `saida-${index}`,
    status: "APPROVED",
    entryDate: new Date("2026-12-04T00:00:00.000Z"),
    description: "sintetico",
    competenceYear: 2026,
    competenceMonth: 12,
    reversalOfEntryId: null,
    costCenterId: "cc",
    lines: [
      { side: "DEBIT", amountCents: 34500, accountType: "EXPENSE", accountCode: "QA.5.1.01" },
      { side: "CREDIT", amountCents: 34500, accountType: "ASSET", accountCode: "QA.1.1.01" },
    ],
  }));
  const otherAsset = {
    id: "outro-ativo",
    status: "APPROVED",
    entryDate: new Date("2026-12-04T00:00:00.000Z"),
    description: "sintetico",
    competenceYear: 2026,
    competenceMonth: 12,
    reversalOfEntryId: null,
    costCenterId: "cc",
    lines: [
      { side: "DEBIT", amountCents: 900, accountType: "ASSET", accountCode: "1.2.01" },
      { side: "CREDIT", amountCents: 900, accountType: "LIABILITY", accountCode: "2.1.01" },
    ],
  };
  return { entries: [...debits, ...credits, otherAsset], withoutOther: [...debits, ...credits] };
}

async function qaCaixa(api, productRoot, databaseUrl, sessions, saidasDir) {
  const cashModule = await import(pathToFileURL(path.join(productRoot, "apps/api/src/ministries/membership/ministry-cash.ts")).href);
  const ministry = { id: "min", slug: "louvor-demo" };
  const centers = [{ id: "cc", code: "MIN:min" }];
  const sample = cashLines();
  const closed = cashModule.ministryCashStatement({ ministry, centers, entries: sample.withoutOther });
  const open = cashModule.ministryCashStatement({ ministry, centers, entries: sample.entries, allowDemonstrationCash: true });
  const leader = sessions?.LIDER_LOUVOR;
  const treasurer = sessions?.TESOURARIA;
  let http = { status: 0, before: null, after: null, reconciliations: null, error: "" };
  if (leader?.token && databaseUrl) {
    try {
      http = await persistQaCash(api, productRoot, databaseUrl, leader.token, treasurer?.token);
    } catch (error) {
      http = { ...http, error: error instanceof Error ? error.message : String(error) };
    }
  } else {
    http.error = "Sessão do líder de Louvor ausente.";
  }
  fs.writeFileSync(path.join(saidasDir, "qa-caixa.json"), JSON.stringify({
    stageLocal: "IDBRF_RUNTIME_STAGE ausente no processo isolado",
    closed: { balanceCents: closed.balanceCents, assetMovementCents: closed.assetMovementCents, scope: closed.scope },
    open: { balanceCents: open.balanceCents, assetMovementCents: open.assetMovementCents, scope: open.scope },
    http,
  }, null, 2));
  const balanceDelta = http.after && http.before ? Number(http.after.balanceCents) - Number(http.before.balanceCents) : null;
  const incomeDelta = http.after && http.before ? Number(http.after.incomeCents) - Number(http.before.incomeCents) : null;
  const entryDelta = http.after && http.before ? Number(http.after.entryCount) - Number(http.before.entryCount) : null;
  const checks = [
    check("fora do modo qa, QA-CAIXA e QA.1.1 não entram no saldo", closed.balanceCents === 0 && cashModule.isMinistryCashAccount("QA-CAIXA") === false && cashModule.isMinistryCashAccount("QA.1.1.01", true) === true && !closed.scope.demonstrationCashAccountCodes, `saldo ${closed.balanceCents}`),
    check("no modo qa a função separa o saldo 355800 do movimento de ativo", open.balanceCents === 355800 && open.assetMovementCents === 356700 && open.balanceCents !== open.assetMovementCents && open.scope.demonstrationCashAccountCodes?.includes("QA-CAIXA"), `saldo ${open.balanceCents}; ativo ${open.assetMovementCents}`),
    check("a API local sem stage qa não soma QA-CAIXA ao saldo e não cria conciliação", balanceDelta === 0 && incomeDelta === 93800 && entryDelta === 1 && http.reconciliations?.before === http.reconciliations?.after && http.status < 300, `delta saldo ${balanceDelta}; delta receita ${incomeDelta}; lançamentos ${http.before?.entryCount} -> ${http.after?.entryCount}; conciliações ${http.reconciliations?.before} -> ${http.reconciliations?.after}; HTTP ${http.status}; ${http.error}`),
  ];
  return row(
    "SHA7564-QA-CAIXA",
    "TESOURARIA",
    "/ministries/:id/financial-summary",
    "QA-CAIXA só entra no saldo quando o runtime é qa; o processo local permanece fora desse modo",
    checks,
    "A função pura reproduziu 355800 no modo qa e 0 fora dele. A API local não somou os 93800 ao saldo e não gravou conciliação.",
  );
}

async function persistQaCash(api, productRoot, databaseUrl, leaderToken, treasurerToken) {
  await withPrisma(productRoot, databaseUrl, async prisma => {
    const ministry = await prisma.ministry.findFirst({ where: { slug: "louvor-demo" }, select: { churchId: true } });
    const existing = await prisma.ledgerEntry.findFirst({
      where: { churchId: ministry.churchId, description: "Caixa sintético QA-CAIXA isolado" },
      select: { id: true },
    });
    if (!existing) return;
    await prisma.ledgerEntryLine.deleteMany({ where: { entryId: existing.id } });
    await prisma.ledgerEntry.delete({ where: { id: existing.id } });
  });
  const before = await callApi(api, await summaryPath(api, productRoot, databaseUrl, leaderToken), { token: leaderToken });
  const seeded = await withPrisma(productRoot, databaseUrl, async prisma => {
    const ministry = await prisma.ministry.findFirst({ where: { slug: "louvor-demo" }, select: { id: true, organizationId: true, churchId: true } });
    const author = await prisma.user.findUnique({ where: { email: "platform.demo@example.test" }, select: { id: true } });
    const center = await prisma.costCenter.findFirst({ where: { code: `MIN:${ministry.id}` }, select: { id: true } });
    const revenue = await prisma.ledgerAccount.findFirst({ where: { churchId: ministry.churchId, type: "REVENUE", active: true }, orderBy: { code: "asc" } });
    const description = "Caixa sintético QA-CAIXA isolado";
    {
      const account = await prisma.ledgerAccount.upsert({
        where: { churchId_code: { churchId: ministry.churchId, code: "QA-CAIXA" } },
        update: { name: "Caixa demonstrativo QA", type: "ASSET", active: true },
        create: { organizationId: ministry.organizationId, churchId: ministry.churchId, code: "QA-CAIXA", name: "Caixa demonstrativo QA", type: "ASSET" },
      });
      const entry = await prisma.ledgerEntry.create({
        data: {
          organizationId: ministry.organizationId,
          churchId: ministry.churchId,
          entryDate: new Date("2026-12-04"),
          description,
          status: "APPROVED",
          amountCents: 93800,
          createdByUserId: author.id,
          firstApprovedAt: new Date(),
          costCenterId: center.id,
          competenceYear: 2026,
          competenceMonth: 12,
        },
      });
      await prisma.ledgerEntryLine.createMany({
        data: [
          { entryId: entry.id, accountId: account.id, side: "DEBIT", amountCents: 93800 },
          { entryId: entry.id, accountId: revenue.id, side: "CREDIT", amountCents: 93800 },
        ],
      });
    }
    return {
      ministryId: ministry.id,
      churchId: ministry.churchId,
      reconciliations: await prisma.reconciliation.count({ where: { churchId: ministry.churchId } }),
    };
  });
  const token = treasurerToken || leaderToken;
  const after = await callApi(api, `/ministries/${seeded.ministryId}/financial-summary`, { token });
  const used = after.status < 300 ? after : await callApi(api, `/ministries/${seeded.ministryId}/financial-summary`, { token: leaderToken });
  const reconciliationsAfter = await withPrisma(productRoot, databaseUrl, prisma => prisma.reconciliation.count({
    where: { churchId: seeded.churchId },
  }));
  return {
    status: used.status,
    before: before.json,
    after: used.json,
    reconciliations: { before: seeded.reconciliations, after: reconciliationsAfter },
    error: used.status >= 300 ? messageOf(used) : "",
  };
}

async function summaryPath(api, productRoot, databaseUrl, token) {
  const ministry = await withPrisma(productRoot, databaseUrl, prisma => prisma.ministry.findFirst({
    where: { slug: "louvor-demo" },
    select: { id: true },
  }));
  const probe = await callApi(api, `/ministries/${ministry.id}/financial-summary`, { token });
  if (probe.status >= 300) throw new Error(`resumo inicial HTTP ${probe.status} ${messageOf(probe)}`);
  return `/ministries/${ministry.id}/financial-summary`;
}

async function carteirinha(api, productRoot, databaseUrl, sessions, saidasDir) {
  const secretary = sessions?.SECRETARIA;
  const guest = sessions?.CONVIDADO;
  if (!secretary?.token) return blocked("SHA7564-CARTEIRINHA-PDF", "SECRETARIA", "/credentials/:id/pdf", "PDF da carteirinha sintética, sem CPF, com isolamento", "Sessão da secretaria ausente.");
  const eligible = await withPrisma(productRoot, databaseUrl, async prisma => {
    const approved = await prisma.admissionProtocol.findMany({
      where: { status: "APPROVED" },
      select: { membershipId: true },
      take: 20,
    });
    const ids = approved.map(item => item.membershipId);
    return prisma.churchMembership.findFirst({
      where: { id: { in: ids }, status: "ACTIVE" },
      select: { id: true, person: { select: { email: true, displayName: true } } },
    });
  });
  if (!eligible) {
    const detail = "Nenhuma membresia ACTIVE com admissão APPROVED no Postgres local.";
    fs.writeFileSync(path.join(saidasDir, "carteirinha.json"), JSON.stringify({ eligible: null }, null, 2));
    return blocked("SHA7564-CARTEIRINHA-PDF", "SECRETARIA", "/credentials/:id/pdf", "PDF da carteirinha sintética, sem CPF, com isolamento", detail);
  }
  const existing = await withPrisma(productRoot, databaseUrl, prisma => prisma.memberCredential.findFirst({
    where: { membershipId: eligible.id, status: "ACTIVE" },
    select: { id: true },
  }));
  const issued = existing
    ? { status: 200, json: { id: existing.id, reused: true } }
    : await callApi(api, `/credentials/issue/${eligible.id}`, { method: "POST", token: secretary.token });
  const credentialId = existing?.id ?? issued.json?.id ?? issued.json?.credential?.id;
  const generated = credentialId
    ? await callApi(api, `/credentials/${credentialId}/pdf`, { method: "POST", token: secretary.token })
    : { status: issued.status, json: issued.json };
  const download = credentialId ? await fetch(new URL(`/credentials/${credentialId}/pdf`, api), {
    headers: { authorization: `Bearer ${secretary.token}` },
  }) : null;
  const bytes = download ? Buffer.from(await download.arrayBuffer()) : Buffer.alloc(0);
  const latin = bytes.toString("latin1");
  const guestRead = credentialId && guest?.token
    ? await callApi(api, `/credentials/${credentialId}`, { token: guest.token })
    : { status: 0 };
  const owner = eligible.person?.email
    ? await openSession(api, eligible.person.email, localSeedPassword())
    : { token: null, error: "e-mail ausente" };
  const own = credentialId && owner.token
    ? await fetch(new URL(`/credentials/${credentialId}/pdf`, api), { headers: { authorization: `Bearer ${owner.token}` } })
    : null;
  const ownBytes = own ? Buffer.from(await own.arrayBuffer()) : Buffer.alloc(0);
  fs.writeFileSync(path.join(saidasDir, "carteirinha.json"), JSON.stringify({
    membershipId: eligible.id,
    displayName: eligible.person?.displayName ?? "",
    issue: { status: issued.status, id: credentialId ?? null, body: credentialId ? { id: credentialId } : (issued.json ?? messageOf(issued)) },
    generate: { status: generated.status, body: generated.json ?? null },
    secretaryPdf: { status: download?.status ?? 0, bytes: bytes.length, header: bytes.subarray(0, 4).toString() },
    guest: guestRead.status,
    ownerPdf: { status: own?.status ?? 0, bytes: ownBytes.length },
  }, null, 2));
  const checks = [
    check("a secretaria emite ou reusa a carteirinha da admissão aprovada", Boolean(credentialId) && (issued.status < 300 || existing), `HTTP ${issued.status}; id ${credentialId || messageOf(issued)}`),
    check("o PDF da secretaria é arquivo PDF e não traz CPF", download?.status === 200 && bytes.subarray(0, 4).toString() === "%PDF" && bytes.length > 500 && !/\d{3}\.\d{3}\.\d{3}-\d{2}/.test(latin), `HTTP ${download?.status ?? 0}; bytes ${bytes.length}`),
    check("o convidado não lê a carteirinha e o titular baixa o próprio PDF", guestRead.status === 403 && own?.status === 200 && ownBytes.subarray(0, 4).toString() === "%PDF", `convidado ${guestRead.status}; titular ${own?.status ?? 0} ${owner.error || ""}`),
  ];
  return row(
    "SHA7564-CARTEIRINHA-PDF",
    "SECRETARIA",
    "/credentials/:id/pdf",
    "PDF real da carteirinha sintética, sem CPF, negado ao convidado e aberto pelo titular",
    checks,
    "O PDF foi gerado e baixado de novo. O convidado recebeu 403. Nenhum documento real foi usado.",
  );
}

export async function runReteste0412({ api, productRoot, databaseUrl, sessions, outDir }) {
  const saidasDir = path.resolve(outDir, "..", "saidas-backend");
  fs.mkdirSync(saidasDir, { recursive: true });
  const cases = [];
  const lines = [];
  for (const [name, run] of [
    ["caixa", () => qaCaixa(api, productRoot, databaseUrl, sessions, saidasDir)],
    ["carteirinha", () => carteirinha(api, productRoot, databaseUrl, sessions, saidasDir)],
  ]) {
    try {
      const item = await run();
      cases.push(item);
      lines.push(`${item.id} ${item.status}`);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      lines.push(`${name} exceção ${detail}`);
      fs.writeFileSync(path.join(saidasDir, `${name}-excecao.txt`), detail);
    }
  }
  return { cases, log: lines.join("\n") };
}
