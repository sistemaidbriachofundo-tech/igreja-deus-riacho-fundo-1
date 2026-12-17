import { createHash } from "node:crypto";
import { BadRequestException, ForbiddenException } from "@nestjs/common";
import type { AuthUser } from "../auth/types/auth-user";
import { FinanceService } from "./finance.service";

const pilot = {
  organizationId: "org1",
  churchId: "church-rf1",
  organizationSlug: "igreja-de-deus",
  churchSlug: "riacho-fundo-1",
  churchName: "Riacho Fundo I (demo)",
};

function actor(role: string): AuthUser {
  return {
    userId: "u-" + role,
    personId: "p-" + role,
    email: role.toLowerCase() + "@example.test",
    grants: [{ roleCode: role as AuthUser["grants"][number]["roleCode"], organizationId: pilot.organizationId, churchId: pilot.churchId }],
  };
}

const now = new Date("2026-11-06T12:00:00.000Z");

function entry(id: string, lines: Array<{ side: string; accountId: string; type: string; code: string }>) {
  return {
    id,
    churchId: pilot.churchId,
    entryDate: now,
    description: "Despesa " + id,
    status: "APPROVED",
    amountCents: 1000,
    createdByUserId: "u-TESOURARIA",
    submittedAt: now,
    firstApprovedByUserId: "u-TESOURARIA",
    firstApprovedAt: now,
    secondApprovedByUserId: "u-PASTOR",
    secondApprovedAt: now,
    rejectedByUserId: null,
    rejectedAt: null,
    rejectionReason: null,
    reversalOfEntryId: null,
    importBatchId: null,
    reconciliationId: null,
    fundId: null,
    costCenterId: "cc",
    competenceYear: 2026,
    competenceMonth: 11,
    createdAt: now,
    updatedAt: now,
    lines: lines.map((line, index) => ({
      id: id + index,
      accountId: line.accountId,
      side: line.side,
      amountCents: 1000,
      memo: null,
      account: { type: line.type, code: line.code },
    })),
  };
}

describe("fechamento da tesouraria", () => {
  const treasurer = actor("TESOURARIA");
  const admin = actor("PLATFORM_ADMIN");
  const leader = actor("LIDER_MINISTERIO");

  it("impede líder de ministério e administrador de operar a baixa", async () => {
    const service = new FinanceService({} as never, { getPilotChurch: async () => pilot } as never, {} as never);
    await expect(service.listAccounts(leader)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.balances(leader)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.exportStatement(leader, "pdf")).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.suggestBankMatches(leader)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.rejectEntry(treasurer, "e1", "nao")).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.markPayablePaid(admin, "ap", { method: "EXTERNAL", paidOn: "2026-11-06" })).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("separa contas a pagar de despesas já reconhecidas no caixa", async () => {
    const rows = [
      entry("pagar", [
        { side: "DEBIT", accountId: "desp", type: "EXPENSE", code: "5.1.01" },
        { side: "CREDIT", accountId: "ap", type: "LIABILITY", code: "2.1.01" },
      ]),
      entry("caixa", [
        { side: "DEBIT", accountId: "desp", type: "EXPENSE", code: "5.1.01" },
        { side: "CREDIT", accountId: "banco", type: "ASSET", code: "1.1.10.01" },
      ]),
    ];
    const service = new FinanceService({
      ledgerEntry: { findMany: async () => rows },
      auditLog: { findMany: async () => [] },
    } as never, { getPilotChurch: async () => pilot } as never, {} as never);
    const payables = await service.listEntries(treasurer, undefined, "payables");
    const settled = await service.listEntries(treasurer, undefined, "settled");
    expect(payables.entries.map(item => item.id)).toEqual(["pagar"]);
    expect(settled.entries.map(item => item.id)).toEqual(["caixa"]);
  });

  it("exporta PDF e Excel sem consultar banco", async () => {
    const service = new FinanceService({
      ledgerEntry: { findMany: async () => [] },
    } as never, { getPilotChurch: async () => pilot } as never, {} as never);
    const pdf = await service.exportStatement(treasurer, "pdf");
    const sheet = await service.exportStatement(admin, "xls");
    expect(pdf.contentType).toBe("application/pdf");
    expect(pdf.bytes.subarray(0, 4).toString()).toBe("%PDF");
    expect(sheet.bytes.toString("utf8")).toContain("Extrato");
    expect(sheet.bytes.toString("utf8")).not.toContain("http");
  });

  it("restringe extrato, exportação e saldo ao período, à conta e ao canal", async () => {
    const rows = [
      {
        ...entry("dentro", [
          { side: "DEBIT", accountId: "banco", type: "ASSET", code: "1.1.10.01" },
          { side: "CREDIT", accountId: "pix", type: "REVENUE", code: "4.2.10.01" },
        ]),
        entryDate: new Date("2026-11-10T12:00:00.000Z"),
        description: "Oferta do culto",
      },
      {
        ...entry("fora", [
          { side: "DEBIT", accountId: "banco", type: "ASSET", code: "1.1.10.01" },
        ]),
        entryDate: new Date("2026-10-01T12:00:00.000Z"),
        description: "Oferta antiga",
      },
      {
        ...entry("outra", [
          { side: "DEBIT", accountId: "caixa", type: "ASSET", code: "1.1.01" },
          { side: "CREDIT", accountId: "desp", type: "EXPENSE", code: "5.1.01" },
        ]),
        entryDate: new Date("2026-11-12T12:00:00.000Z"),
        description: "Caixa local",
      },
    ];
    const service = new FinanceService({
      ledgerEntry: { findMany: async () => rows },
      ledgerEntryLine: { findMany: async () => [
        { side: "DEBIT", amountCents: 1000, accountId: "banco", account: { id: "banco", code: "1.1.10.01", name: "Banco", type: "ASSET" }, entry: { costCenterId: null, entryDate: new Date("2026-11-10T00:00:00.000Z") } },
        { side: "DEBIT", amountCents: 5000, accountId: "banco", account: { id: "banco", code: "1.1.10.01", name: "Banco", type: "ASSET" }, entry: { costCenterId: null, entryDate: new Date("2026-12-01T00:00:00.000Z") } },
        { side: "DEBIT", amountCents: 700, accountId: "card", account: { id: "card", code: "1.2.20.01", name: "Cartão", type: "ASSET" }, entry: { costCenterId: null, entryDate: new Date("2026-11-02T00:00:00.000Z") } },
      ] },
      auditLog: { findMany: async () => [] },
    } as never, { getPilotChurch: async () => pilot } as never, {} as never);

    const listed = await service.listEntries(treasurer, undefined, undefined, {
      from: "2026-11-01", to: "2026-11-30", accountId: "banco", channel: "pix",
    });
    expect(listed.entries.map(item => item.id)).toEqual(["dentro"]);
    expect(listed.period).toEqual({ from: "2026-11-01", to: "2026-11-30", accountId: "banco", channel: "pix" });

    const sheet = await service.exportStatement(treasurer, "xls", { from: "2026-11-01", to: "2026-11-30" });
    const xml = sheet.bytes.toString("utf8");
    expect(xml).toContain("Oferta do culto");
    expect(xml).toContain("Caixa local");
    expect(xml).not.toContain("Oferta antiga");
    expect(xml).toContain("Período 2026-11-01 a 2026-11-30");
    expect(xml).toContain("Nenhuma conta bancária foi consultada");
    expect(xml).not.toContain("http");
    const pdf = await service.exportStatement(treasurer, "pdf", { from: "2026-11-01", to: "2026-11-30" });
    expect(pdf.bytes.subarray(0, 4).toString()).toBe("%PDF");

    const position = await service.balances(treasurer, "2026-11-30");
    expect(position.liveBankApis).toBe(false);
    expect(position.asOf).toBe("2026-11-30");
    expect(position.banks).toEqual([expect.objectContaining({ accountId: "banco", balanceCents: 1000 })]);
    expect(position.channels).toEqual(expect.arrayContaining([
      { id: "cartao", name: "Cartão a receber", balanceCents: 700 },
      { id: "bancos", name: "Caixa e bancos", balanceCents: 1000 },
    ]));
    await expect(service.listEntries(treasurer, undefined, undefined, { from: "2026-11-30", to: "2026-11-01" }))
      .rejects.toBeInstanceOf(BadRequestException);
    await expect(service.listEntries(treasurer, undefined, undefined, { channel: "boleto" }))
      .rejects.toBeInstanceOf(BadRequestException);
  });

  it("reimportar o mesmo OFX devolve o lote existente", async () => {
    const batches: Array<{ id: string; fileHash?: string; format: string; lines: unknown[] }> = [];
    const service = new FinanceService({
      bankImportBatch: {
        findMany: async ({ where }: { where: { fileHash?: string; format?: string } }) =>
          batches.filter(batch => batch.fileHash === where.fileHash && batch.format === where.format),
      },
      $transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn({
        bankImportBatch: {
          create: async ({ data }: { data: { fileHash?: string; format: string; status: string; adapter: string; filename: string; stubNote: string | null; lineCount: number; lines: { create: Array<{ postedAt: Date; amountCents: number; description: string; externalRef: string | null; matchStatus: string }> } } }) => {
            const batch = {
              id: "lote-" + (batches.length + 1),
              churchId: pilot.churchId,
              format: data.format,
              status: data.status,
              adapter: data.adapter,
              filename: data.filename,
              stubNote: data.stubNote,
              lineCount: data.lineCount,
              fileHash: data.fileHash,
              createdByUserId: treasurer.userId,
              createdAt: now,
              updatedAt: now,
              lines: data.lines.create,
            };
            batches.push(batch);
            return batch;
          },
        },
        auditLog: { create: async () => ({}) },
      }),
    } as never, { getPilotChurch: async () => pilot } as never, {} as never);
    const payload = "<OFX><STMTTRN><DTPOSTED>20261102<TRNAMT>10.00<FITID>SYN-329<NAME>Oferta teste</STMTTRN></OFX>";
    const first = await service.createImport(treasurer, { format: "OFX", filename: "culto.ofx", textContent: payload });
    const second = await service.createImport(treasurer, { format: "OFX", filename: "culto-copia.ofx", textContent: payload });
    expect(first.alreadyImported).toBe(false);
    expect(first.lineCount).toBe(1);
    expect(second.alreadyImported).toBe(true);
    expect(second.id).toBe(first.id);
    expect(batches).toHaveLength(1);
  });

  it("recheck concorrente devolve o mesmo lote e não grava outra linha", async () => {
    const payload = "<OFX><STMTTRN><DTPOSTED>20261102<TRNAMT>10.00<FITID>SYN-RACE<NAME>Oferta concorrente</STMTTRN></OFX>";
    const fileHash = createHash("sha256").update(payload).digest("hex");
    const winner = {
      id: "lote-vencedor",
      organizationId: pilot.organizationId,
      churchId: pilot.churchId,
      format: "OFX",
      status: "PARSED",
      adapter: "FILE",
      filename: "culto.ofx",
      stubNote: "OFX já gravado pelo primeiro pedido",
      lineCount: 1,
      fileHash,
      createdByUserId: treasurer.userId,
      createdAt: now,
      updatedAt: now,
      lines: [{
        id: "ln-vencedor",
        postedAt: new Date("2026-11-02T00:00:00.000Z"),
        amountCents: 1000,
        description: "Oferta concorrente",
        externalRef: "SYN-RACE",
        matchStatus: "UNMATCHED",
        matchedEntryId: null,
      }],
    };
    let creates = 0;
    const service = new FinanceService({
      bankImportBatch: { findMany: async () => [] },
      $transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn({
        $executeRaw: async () => 1,
        bankImportBatch: {
          findFirst: async ({ where }: { where: { organizationId?: string; churchId?: string; accountId?: string | null; fileHash?: string } }) => {
            expect(where.organizationId).toBe(pilot.organizationId);
            expect(where.churchId).toBe(pilot.churchId);
            expect(where.accountId).toBeNull();
            expect(where.fileHash).toBe(fileHash);
            return winner;
          },
          create: async () => {
            creates += 1;
            throw new Error("o recheck não pode abrir outro lote");
          },
        },
        auditLog: { create: async () => ({}) },
      }),
    } as never, { getPilotChurch: async () => pilot } as never, {} as never);
    const again = await service.createImport(treasurer, { format: "OFX", filename: "culto-2.ofx", textContent: payload });
    expect(again.alreadyImported).toBe(true);
    expect(again.id).toBe(winner.id);
    expect(again.lineCount).toBe(1);
    expect(again.lines).toHaveLength(1);
    expect(creates).toBe(0);
  });

  it("não reutiliza OFX de outra organização ou igreja", async () => {
    const payload = "<OFX><STMTTRN><DTPOSTED>20261102<TRNAMT>10.00<FITID>SYN-OUTRA<NAME>Oferta alheia</STMTTRN></OFX>";
    const fileHash = createHash("sha256").update(payload).digest("hex");
    const created: string[] = [];
    const service = new FinanceService({
      bankImportBatch: { findMany: async () => [] },
      $transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn({
        $executeRaw: async () => 1,
        bankImportBatch: {
          findFirst: async () => ({
            id: "lote-alheio",
            organizationId: "outra-org",
            churchId: "outra-igreja",
            format: "OFX",
            status: "PARSED",
            fileHash,
            filename: "alheio.ofx",
            stubNote: null,
            lineCount: 1,
            createdByUserId: "u-outro",
            createdAt: now,
            updatedAt: now,
            lines: [],
          }),
          create: async ({ data }: { data: { lines: { create: unknown[] } } }) => {
            created.push("lote");
            return {
              id: "lote-local",
              churchId: pilot.churchId,
              format: "OFX",
              status: "PARSED",
              adapter: "FILE",
              filename: "local.ofx",
              stubNote: null,
              lineCount: data.lines.create.length,
              createdByUserId: treasurer.userId,
              createdAt: now,
              updatedAt: now,
              lines: data.lines.create,
            };
          },
        },
        auditLog: { create: async () => ({}) },
      }),
    } as never, { getPilotChurch: async () => pilot } as never, {} as never);
    const local = await service.createImport(treasurer, { format: "OFX", filename: "local.ofx", textContent: payload });
    expect(local.alreadyImported).toBe(false);
    expect(local.id).toBe("lote-local");
    expect(local.lineCount).toBe(1);
    expect(created).toEqual(["lote"]);
  });

  it("sugere vínculo só quando o dia e o valor da conta coincidem", async () => {
    const writes: string[] = [];
    const service = new FinanceService({
      bankStatementLine: {
        findMany: async () => [
          { id: "l1", postedAt: new Date("2026-11-02T12:00:00.000Z"), amountCents: 1000, description: "PIX TESTE", matchStatus: "UNMATCHED", batch: { accountId: "banco" } },
          { id: "l2", postedAt: new Date("2026-11-03T12:00:00.000Z"), amountCents: 1000, description: "SEM PAR", matchStatus: "UNMATCHED", batch: { accountId: "banco" } },
          { id: "l3", postedAt: new Date("2026-10-01T12:00:00.000Z"), amountCents: 500, description: "FORA", matchStatus: "UNMATCHED", batch: { accountId: "banco" } },
        ],
        update: async () => { writes.push("bank-line"); },
      },
      ledgerEntry: {
        findMany: async () => [
          { id: "e1", entryDate: new Date("2026-11-02T15:00:00.000Z"), description: "Oferta", status: "APPROVED", lines: [{ accountId: "banco", side: "DEBIT", amountCents: 1000 }] },
          { id: "e2", entryDate: new Date("2026-10-01T15:00:00.000Z"), description: "Antiga", status: "APPROVED", lines: [{ accountId: "banco", side: "DEBIT", amountCents: 500 }] },
        ],
        update: async () => { writes.push("entry"); },
      },
      $transaction: async () => { writes.push("transaction"); },
    } as never, { getPilotChurch: async () => pilot } as never, {} as never);
    const result = await service.suggestBankMatches(treasurer, { from: "2026-11-01", to: "2026-11-30" });
    expect(result.liveBankApi).toBe(false);
    expect(result.suggestions).toEqual([
      { lineId: "l1", entryId: "e1", amountCents: 1000, postedAt: "2026-11-02", description: "PIX TESTE", entryDescription: "Oferta" },
    ]);
    expect(writes).toEqual([]);
    expect(result.suggestions.some(item => "matchedEntryId" in item)).toBe(false);
  });

  it("descarta linha repetida e neutraliza fórmula do CSV", async () => {
    const created: Array<{ description: string; externalRef: string | null }> = [];
    const tx = {
      bankImportBatch: {
        create: async ({ data }: { data: { lines: { create: Array<{ description: string; externalRef: string | null }> } } }) => {
          created.push(...data.lines.create);
          return {
            id: "batch", churchId: pilot.churchId, format: "CSV", status: "PARSED", filename: "extrato.csv",
            stubNote: null, lineCount: data.lines.create.length, createdByUserId: treasurer.userId,
            createdAt: now, updatedAt: now, lines: [],
          };
        },
      },
      auditLog: { create: async () => ({}) },
    };
    const service = new FinanceService({
      $transaction: async (fn: (value: typeof tx) => Promise<unknown>) => fn(tx),
    } as never, { getPilotChurch: async () => pilot } as never, {} as never);
    await service.createImport(treasurer, {
      format: "CSV",
      filename: "extrato.csv",
      textContent: "2026-11-01,25000,Oferta,FIT-1\n2026-11-01,25000,Oferta,FIT-1\n2026-11-02,10,=cmd",
    });
    expect(created.map(line => line.description)).toEqual(["Oferta", "'=cmd"]);
    expect(created[1].externalRef).toBeNull();
  });
});
