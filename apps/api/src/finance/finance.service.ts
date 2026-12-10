import { createHash } from "node:crypto";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  BANK_IMPORT_ADAPTERS,
  BANK_IMPORT_FORMATS,
  BUDGET_STATUSES,
  LEDGER_ACCOUNT_TYPES,
  canAccessFinance,
  hasAccess,
  ROLE_CODES,
  checkBalancedLines,
  isBankStatementAccount,
  isMercadoPagoStatementAccount,
  isValidCompetence,
  nextDualApprovalStage,
  parseOfxLines,
  parseSyntheticCsvLines,
  dedupeStatementLines,
  type BankImportAdapterCode,
  type BankImportFormatCode,
  type BudgetStatusCode,
  type LedgerAccountTypeCode,
  type LedgerLineInput,
} from "@idbrf/shared";
import type { Prisma } from "@prisma/client";
import type { AuthUser } from "../auth/types/auth-user";
import { requireMinistryInPilot } from "../common/ministry-access";
import { PrismaService } from "../prisma/prisma.service";
import { PilotService } from "../pilot/pilot.service";
import { PrivateStorageService } from "../storage/private-storage.service";
import { listBankAdapters, requireBankAdapter } from "./bank-adapters";
import { parseMercadoPagoReleases } from "./mercado-pago-releases";
import { pastoralExpenseLines } from "./pastoral-expense";
import { entryMatchesChannel, projectBankBalances } from "./statement-balances";
import { renderStatementPdf, renderStatementSheet } from "./statement-export";

type PilotScope = {
  organizationId: string;
  churchId: string;
};

const PAYABLE_PAYMENT_ACTION = "ledger.payable.paid";
type PayablePaymentMethod = "CASH" | "EXTERNAL" | "EXISTING";

export interface StatementRange {
  from?: string;
  to?: string;
  accountId?: string;
  channel?: string;
}

function isPayableAccount(account: { type: string; code: string }) {
  return account.type === "LIABILITY" && /^2\.1(\.|$)/.test(account.code);
}

function isCashAccount(account: { type: string; code: string }) {
  return account.type === "ASSET" && /^1\.1(\.|$)/.test(account.code);
}

const ATTACHMENT_SIGNATURES = new Map([
  ["application/pdf", Buffer.from("%PDF-")],
  ["image/jpeg", Buffer.from([0xff, 0xd8, 0xff])],
  ["image/png", Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])],
]);
const ATTACHMENT_MAX_BYTES = 5 * 1024 * 1024;

@Injectable()
export class FinanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pilot: PilotService,
    private readonly storage: PrivateStorageService,
  ) {}

  listBankAdapters() {
    return { adapters: listBankAdapters(), liveBankApis: false as const };
  }

  // —— Plano de contas ——

  async listAccounts(actor: AuthUser) {
    const pilot = await this.requireFinance(actor, "read");
    const accounts = await this.prisma.ledgerAccount.findMany({
      where: {
        organizationId: pilot.organizationId,
        churchId: pilot.churchId,
      },
      orderBy: { code: "asc" },
    });
    return {
      churchId: pilot.churchId,
      accounts: accounts.map((a) => this.toAccountDto(a)),
    };
  }

  async createAccount(
    actor: AuthUser,
    input: {
      code: string;
      name: string;
      type: string;
      parentId?: string;
      costCenter?: string;
      costCenterId?: string;
    },
  ) {
    const pilot = await this.requireFinance(actor);
    const code = input.code?.trim();
    const name = input.name?.trim();
    if (!code || !name) {
      throw new BadRequestException("code e name são obrigatórios");
    }
    const type = this.requireAccountType(input.type);
    if (input.parentId) {
      await this.requireAccountInPilot(pilot, input.parentId);
    }
    let costCenterLabel = input.costCenter?.trim() || null;
    let costCenterId: string | null = null;
    if (input.costCenterId) {
      const cc = await this.requireCostCenterInPilot(pilot, input.costCenterId);
      costCenterId = cc.id;
      costCenterLabel = costCenterLabel ?? cc.code;
    }

    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.ledgerAccount.findUnique({
        where: {
          churchId_code: { churchId: pilot.churchId, code },
        },
      });
      if (existing) {
        throw new ConflictException({
          code: "LEDGER_ACCOUNT_CODE_EXISTS",
          message: "Código já existe neste plano de contas",
        });
      }

      const row = await tx.ledgerAccount.create({
        data: {
          organizationId: pilot.organizationId,
          churchId: pilot.churchId,
          code,
          name,
          type,
          parentId: input.parentId ?? null,
          costCenter: costCenterLabel,
          costCenterId,
        },
      });

      await tx.auditLog.create({
        data: {
          actorUserId: actor.userId,
          action: "ledger.account.create",
          resourceType: "ledger_account",
          resourceId: row.id,
          organizationId: pilot.organizationId,
          churchId: pilot.churchId,
          metadata: { code, type, costCenterId },
        },
      });

      return this.toAccountDto(row);
    });
  }

  async getAccount(actor: AuthUser, accountId: string) {
    const pilot = await this.requireFinance(actor);
    const row = await this.requireAccountInPilot(pilot, accountId);
    return this.toAccountDto(row);
  }

  async patchAccount(
    actor: AuthUser,
    accountId: string,
    input: {
      name?: string;
      active?: boolean;
      costCenter?: string | null;
      costCenterId?: string | null;
    },
  ) {
    const pilot = await this.requireFinance(actor);
    await this.requireAccountInPilot(pilot, accountId);

    let costCenterIdPatch: string | null | undefined;
    let costCenterLabelPatch: string | null | undefined;
    if (input.costCenterId !== undefined) {
      if (input.costCenterId === null || input.costCenterId === "") {
        costCenterIdPatch = null;
      } else {
        const cc = await this.requireCostCenterInPilot(
          pilot,
          input.costCenterId,
        );
        costCenterIdPatch = cc.id;
        costCenterLabelPatch = cc.code;
      }
    }
    if (input.costCenter !== undefined) {
      costCenterLabelPatch = input.costCenter?.trim() || null;
    }

    return this.prisma.$transaction(async (tx) => {
      const row = await tx.ledgerAccount.update({
        where: { id: accountId },
        data: {
          ...(input.name !== undefined ? { name: input.name.trim() } : {}),
          ...(input.active !== undefined ? { active: input.active } : {}),
          ...(costCenterLabelPatch !== undefined
            ? { costCenter: costCenterLabelPatch }
            : {}),
          ...(costCenterIdPatch !== undefined
            ? { costCenterId: costCenterIdPatch }
            : {}),
        },
      });

      await tx.auditLog.create({
        data: {
          actorUserId: actor.userId,
          action: "ledger.account.patch",
          resourceType: "ledger_account",
          resourceId: row.id,
          organizationId: pilot.organizationId,
          churchId: pilot.churchId,
          metadata: { active: row.active, costCenterId: row.costCenterId },
        },
      });

      return this.toAccountDto(row);
    });
  }

  /** Uma despesa reconhecida requer registro ou conferência de TESOURARIA e aprovação de PASTOR.
   * Taxas técnicas 5.9 não são tratadas como despesa de fornecedor.
   * A relação account é carregada pelo Prisma, nunca classificada por texto enviado pelo cliente.
   */
  private isExpenseForPastor(lines: Array<{
    side: string; account?: { type: string; code: string } | null;
  }>) {
    return lines.some(line => line.side === "DEBIT" && line.account?.type === "EXPENSE"
      && !/^5\.9(\.|$)/.test(line.account.code));
  }

  async listExpenseApprovals(actor: AuthUser, focusId?: string, history = false) {
    const pilot = await this.pilot.getPilotChurch();
    const scope = { organizationId: pilot.organizationId, churchId: pilot.churchId };
    if ((actor.churchId && actor.churchId !== scope.churchId)
      || (actor.organizationId && actor.organizationId !== scope.organizationId)
      || !hasAccess(actor.grants, { ...scope, roleCodes: [ROLE_CODES.PASTOR, ROLE_CODES.TESOURARIA] })) {
      throw new ForbiddenException("Somente tesoureiro e pastor da congregação consultam essas aprovações.");
    }
    const include = {
      include: { lines: { include: { account: { select: { type: true, code: true } } } } },
    } as const;
    if (history) {
      const rows = await this.prisma.ledgerEntry.findMany({
        where: {
          ...scope,
          reversalOfEntryId: null,
          status: { in: ["PENDING_APPROVAL", "APPROVED", "REJECTED"] },
          lines: pastoralExpenseLines,
          OR: [{ firstApprovedAt: { not: null } }, { secondApprovedAt: { not: null } }],
        },
        orderBy: [{ updatedAt: "desc" }, { createdAt: "desc" }],
        take: 100,
        ...include,
      });
      const payments = await this.approvedPayablePayments(this.prisma, scope, rows.map((row) => row.id));
      return {
        entries: rows.map((row) => {
          const payment = payments.get(row.id);
          return {
            id: row.id,
            description: row.description,
            entryDate: row.entryDate.toISOString().slice(0, 10),
            status: row.status,
            amountCents: row.amountCents,
            createdByUserId: row.createdByUserId,
            firstApprovedByUserId: row.firstApprovedByUserId,
            secondApprovedAt: row.secondApprovedAt?.toISOString() ?? null,
            rejectedAt: row.rejectedAt?.toISOString() ?? null,
            rejectionReason: row.rejectionReason,
            approvalFlow: "TREASURER_THEN_PASTOR" as const,
            payable: this.payableAccountId(row) !== null,
            payment: payment ? { paidOn: payment.paidOn } : null,
          };
        }),
      };
    }
    const scopeFilter = { ...scope, status: "PENDING_APPROVAL" as const, lines: pastoralExpenseLines };
    const [rows, focus] = await Promise.all([
      this.prisma.ledgerEntry.findMany({
        where: scopeFilter, orderBy: [{ submittedAt: "asc" }, { createdAt: "asc" }], take: 100, ...include,
      }),
      focusId ? this.prisma.ledgerEntry.findFirst({ where: { ...scopeFilter, id: focusId }, ...include }) : null,
    ]);
    const entries = focus && !rows.some(row => row.id === focus.id) ? [focus, ...rows] : rows;
    return { entries: entries.map(row => this.toEntryDto(row)) };
  }

  // —— Lançamentos ——

  async createExpense(actor: AuthUser, input: {
    requestId: string;
    entryDate: string;
    description: string;
    expenseAccountId: string;
    cashAccountId: string;
    amountCents: number;
    costCenterId?: string;
  }) {
    return this.createEntry(actor, {
      entryDate: input.entryDate,
      description: input.description,
      costCenterId: input.costCenterId,
      lines: [
        { accountId: input.expenseAccountId, side: "DEBIT", amountCents: input.amountCents, memo: "treasury:expense" },
        { accountId: input.cashAccountId, side: "CREDIT", amountCents: input.amountCents, memo: "treasury:cash" },
      ],
    }, `expense-${input.requestId}`);
  }

  async listEntries(
    actor: AuthUser,
    status?: string,
    bucket?: "payables" | "settled",
    range?: StatementRange,
  ) {
    const pilot = await this.requireFinance(actor, "read");
    const bounds = this.statementBounds(range);
    const rows = await this.prisma.ledgerEntry.findMany({
      where: {
        organizationId: pilot.organizationId,
        churchId: pilot.churchId,
        ...(status ? { status: status as never } : {}),
        ...(bounds.fromDate || bounds.toDate
          ? { entryDate: { ...(bounds.fromDate ? { gte: bounds.fromDate } : {}), ...(bounds.toDate ? { lte: bounds.toDate } : {}) } }
          : {}),
      },
      orderBy: [{ entryDate: "desc" }, { createdAt: "desc" }],
      include: { lines: { include: { account: { select: { type: true, code: true } } } } },
    });
    const payments = await this.approvedPayablePayments(this.prisma, pilot, rows.map(row => row.id));
    const entries = rows.flatMap(row => {
      if (!this.entryInBounds(row, bounds)) return [];
      const payableAccountId = this.payableAccountId(row);
      const payment = payments.get(row.id) ?? null;
      const item = { ...this.toEntryDto(row), payment, payableAccountId };
      if (bucket === "payables" && !(payableAccountId && !payment)) return [];
      if (bucket === "settled" && !(payment || (row.status === "APPROVED" && !payableAccountId && this.isExpenseForPastor(row.lines)))) return [];
      return [item];
    });
    return {
      churchId: pilot.churchId,
      bucket: bucket ?? "all",
      period: bounds.period,
      entries,
    };
  }

  async balances(actor: AuthUser, asOf?: string) {
    const pilot = await this.requireFinance(actor, "read");
    const bounds = asOf?.trim() ? this.statementBounds({ to: asOf }) : undefined;
    const lines = await this.prisma.ledgerEntryLine.findMany({
      where: {
        entry: {
          organizationId: pilot.organizationId,
          churchId: pilot.churchId,
          status: { in: ["APPROVED", "REVERSED"] },
          ...(bounds?.toDate ? { entryDate: { lte: bounds.toDate } } : {}),
        },
      },
      select: {
        side: true,
        amountCents: true,
        accountId: true,
        account: { select: { id: true, code: true, name: true, type: true } },
        entry: { select: { costCenterId: true, entryDate: true } },
      },
    });
    const visible = bounds?.toDate
      ? lines.filter(line => line.entry.entryDate instanceof Date && line.entry.entryDate.getTime() <= bounds.toDate!.getTime())
      : lines;
    return { churchId: pilot.churchId, asOf: bounds?.period.to ?? null, ...projectBankBalances(visible) };
  }

  async exportStatement(actor: AuthUser, format: "pdf" | "xls", range?: StatementRange) {
    const bounds = this.statementBounds(range);
    const listed = await this.listEntries(actor, undefined, undefined, range);
    const rows = listed.entries.map(entry => ({
      date: entry.entryDate,
      description: entry.description,
      amountCents: entry.amountCents,
      status: entry.payableAccountId && !entry.payment ? "A pagar" : entry.payment ? "Baixada" : entry.status,
      costCenterId: entry.costCenterId,
    }));
    const note = `${bounds.label}. Nenhuma conta bancária foi consultada.`;
    if (format === "pdf") {
      return { bytes: await renderStatementPdf(rows, note), contentType: "application/pdf", filename: "extrato.pdf" };
    }
    return {
      bytes: Buffer.from(renderStatementSheet(rows, note), "utf8"),
      contentType: "application/vnd.ms-excel",
      filename: "extrato.xls",
    };
  }

  private payableAccountId(row: {
    status: string;
    reversalOfEntryId: string | null;
    lines: Array<{ side: string; accountId: string; account: { type: string; code: string } }>;
  }) {
    if (row.status !== "APPROVED" || row.reversalOfEntryId || row.lines.length !== 2) return null;
    const expense = row.lines.find(line => line.side === "DEBIT" && line.account.type === "EXPENSE");
    const payable = row.lines.find(line => line.side === "CREDIT" && isPayableAccount(line.account));
    return expense && payable ? payable.accountId : null;
  }

  private async approvedPayablePayments(
    db: Pick<Prisma.TransactionClient, "auditLog" | "ledgerEntry">,
    pilot: PilotScope,
    payableIds: string[],
  ) {
    const payments = new Map<string, { settlementId: string; paidOn: string; method: PayablePaymentMethod }>();
    if (payableIds.length === 0) return payments;
    const logs = await db.auditLog.findMany({
      where: { ...pilot, action: PAYABLE_PAYMENT_ACTION, resourceId: { in: payableIds } },
      select: { resourceId: true, metadata: true },
    });
    const links = logs.flatMap<{ payableId: string; settlementId: string; method: PayablePaymentMethod }>(log => {
      const value = log.metadata;
      if (!log.resourceId || value === null || typeof value !== "object" || Array.isArray(value)) return [];
      const { settlementId, method } = value;
      if (typeof settlementId !== "string" || (method !== "CASH" && method !== "EXTERNAL" && method !== "EXISTING")) return [];
      return [{ payableId: log.resourceId, settlementId, method }];
    });
    if (!links.length) return payments;
    const settlements = await db.ledgerEntry.findMany({
      where: { ...pilot, id: { in: links.map(link => link.settlementId) }, status: "APPROVED" },
      select: { id: true, entryDate: true },
    });
    const dates = new Map(settlements.map(row => [row.id, row.entryDate.toISOString().slice(0, 10)]));
    for (const { payableId, settlementId, method } of links) {
      const paidOn = dates.get(settlementId);
      if (paidOn) payments.set(payableId, { settlementId, paidOn, method });
    }
    return payments;
  }

  async markPayablePaid(actor: AuthUser, entryId: string, input: {
    method: PayablePaymentMethod;
    paidOn?: string;
    cashAccountId?: string;
    settlementId?: string;
  }) {
    const pilot = await this.requireFinance(actor);
    return this.prisma.$transaction(async tx => {
      const entryIds = input.settlementId
        ? [entryId, input.settlementId].sort((left, right) => left.localeCompare(right))
        : [entryId];
      for (const id of new Set(entryIds)) {
        await tx.$executeRaw`SELECT id FROM ledger_entries WHERE id = ${id} AND church_id = ${pilot.churchId} FOR UPDATE`;
      }
      const payable = await tx.ledgerEntry.findFirst({
        where: { ...pilot, id: entryId },
        include: { lines: { include: { account: true } } },
      });
      if (!payable) throw new NotFoundException("Conta a pagar não encontrada.");
      const payableAccountId = this.payableAccountId(payable);
      if (!payableAccountId) throw new BadRequestException("A baixa exige uma conta a pagar aprovada.");
      const existing = (await this.approvedPayablePayments(tx, pilot, [entryId])).get(entryId);
      if (existing) return existing;

      let settlement;
      if (input.method === "EXISTING") {
        const candidate = input.settlementId && await tx.ledgerEntry.findFirst({
          where: { ...pilot, id: input.settlementId, status: "APPROVED", reversalOfEntryId: null },
          include: { lines: { include: { account: true } } },
        });
        if (!candidate || candidate.lines.length !== 2 || candidate.amountCents !== payable.amountCents
          || candidate.fundId !== payable.fundId || candidate.costCenterId !== payable.costCenterId
          || !candidate.lines.some(line => line.side === "DEBIT" && line.accountId === payableAccountId)
          || !candidate.lines.some(line => line.side === "CREDIT" && isCashAccount(line.account))) {
          throw new BadRequestException("Selecione um pagamento aprovado da mesma conta, valor e centro de custo.");
        }
        const previousLink = await tx.auditLog.findFirst({
          where: { ...pilot, action: PAYABLE_PAYMENT_ACTION, metadata: { path: ["settlementId"], equals: candidate.id } },
          select: { id: true },
        });
        if (previousLink) throw new ConflictException("Esse pagamento já está vinculado a uma conta.");
        settlement = candidate;
      } else {
        const paidOn = input.paidOn ?? "";
        const entryDate = this.parseDateOnly(paidOn, "Data do pagamento");
        const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
        if (!/^\d{4}-\d{2}-\d{2}$/.test(paidOn) || paidOn !== entryDate.toISOString().slice(0, 10) || paidOn > today) {
          throw new BadRequestException("Informe uma data de pagamento válida, até hoje.");
        }
        const account = input.cashAccountId && await tx.ledgerAccount.findFirst({
          where: { ...pilot, id: input.cashAccountId, active: true },
        });
        if (!account || !isCashAccount(account)) throw new BadRequestException("Selecione a conta de caixa ou banco usada no pagamento.");
        const competenceYear = entryDate.getUTCFullYear();
        const competenceMonth = entryDate.getUTCMonth() + 1;
        await this.assertPeriodOpen(pilot, competenceYear, competenceMonth, tx);
        settlement = await tx.ledgerEntry.create({
          data: {
            ...pilot,
            entryDate,
            description: `Pagamento · ${payable.description}`,
            status: "APPROVED",
            amountCents: payable.amountCents,
            createdByUserId: actor.userId,
            costCenterId: payable.costCenterId,
            fundId: payable.fundId,
            competenceYear,
            competenceMonth,
            lines: { create: [
              { accountId: payableAccountId, side: "DEBIT", amountCents: payable.amountCents },
              { accountId: account.id, side: "CREDIT", amountCents: payable.amountCents },
            ] },
          },
        });
      }

      await tx.auditLog.create({ data: {
        ...pilot,
        actorUserId: actor.userId,
        action: PAYABLE_PAYMENT_ACTION,
        resourceType: "ledger_entry",
        resourceId: entryId,
        metadata: { settlementId: settlement.id, method: input.method },
      } });
      return { settlementId: settlement.id, method: input.method, paidOn: settlement.entryDate.toISOString().slice(0, 10) };
    });
  }

  async createEntry(
    actor: AuthUser,
    input: {
      entryDate: string;
      description: string;
      lines: LedgerLineInput[];
      fundId?: string;
      costCenterId?: string;
      competenceYear?: number;
      competenceMonth?: number;
    },
    expenseId?: string,
  ) {
    const pilot = await this.requireFinance(actor, expenseId ? "expense-create" : "write");
    const description = input.description?.trim();
    if (!description) {
      throw new BadRequestException("description é obrigatória");
    }
    if (expenseId && description.length < 4) {
      throw new BadRequestException("Descreva a despesa com pelo menos quatro caracteres.");
    }
    const entryDate = this.parseDateOnly(input.entryDate, "entryDate");
    const competenceYear =
      input.competenceYear ?? entryDate.getUTCFullYear();
    const competenceMonth =
      input.competenceMonth ?? entryDate.getUTCMonth() + 1;
    if (!isValidCompetence(competenceYear, competenceMonth)) {
      throw new BadRequestException({
        code: "INVALID_COMPETENCE",
        message: "competenceYear/Month inválidos",
      });
    }

    const balance = checkBalancedLines(input.lines ?? []);
    if (!balance.ok) {
      throw new BadRequestException({
        code: "LEDGER_ENTRY_UNBALANCED",
        message: "Lançamento desbalanceado",
        reason: balance.reason,
      });
    }

    await this.assertPeriodOpen(pilot, competenceYear, competenceMonth);

    const accountIds = [...new Set(input.lines.map((l) => l.accountId))];
    const accounts = await this.prisma.ledgerAccount.findMany({
      where: {
        id: { in: accountIds },
        organizationId: pilot.organizationId,
        churchId: pilot.churchId,
        active: true,
      },
    });
    if (accounts.length !== accountIds.length) {
      throw new BadRequestException("Conta inválida ou inativa no escopo");
    }
    if (expenseId) {
      const debit = input.lines.find(line => line.side === "DEBIT");
      const credit = input.lines.find(line => line.side === "CREDIT");
      const expense = accounts.find(account => account.id === debit?.accountId);
      const cash = accounts.find(account => account.id === credit?.accountId);
      if (!this.isExpenseForPastor([{ side: "DEBIT", account: expense }])
        || cash?.type !== "ASSET" || !/^1\.1(\.|$)/.test(cash.code)) {
        throw new BadRequestException("Selecione uma categoria de despesa e uma conta bancária válidas.");
      }
    }

    let fundId: string | null = null;
    let costCenterId: string | null = null;
    if (input.fundId) {
      fundId = (await this.requireFundInPilot(pilot, input.fundId)).id;
    }
    if (input.costCenterId) {
      costCenterId = (
        await this.requireCostCenterInPilot(pilot, input.costCenterId)
      ).id;
    }

    const submittedAt = expenseId ? new Date() : null;
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.ledgerEntry.create({
        data: {
          organizationId: pilot.organizationId,
          churchId: pilot.churchId,
          entryDate,
          description,
          status: "DRAFT",
          ...(expenseId ? {
            id: expenseId,
            status: "PENDING_APPROVAL" as const,
            submittedAt,
            firstApprovedByUserId: actor.userId,
            firstApprovedAt: submittedAt,
          } : {}),
          amountCents: balance.amountCents,
          createdByUserId: actor.userId,
          fundId,
          costCenterId,
          competenceYear,
          competenceMonth,
          lines: {
            create: input.lines.map((l) => ({
              accountId: l.accountId,
              side: l.side as "DEBIT" | "CREDIT",
              amountCents: l.amountCents,
              memo: l.memo?.trim() || null,
            })),
          },
        },
        include: { lines: { include: { account: { select: { type: true, code: true } } } } },
      });

      await tx.auditLog.create({
        data: {
          actorUserId: actor.userId,
          action: "ledger.entry.create",
          resourceType: "ledger_entry",
          resourceId: row.id,
          organizationId: pilot.organizationId,
          churchId: pilot.churchId,
          metadata: {
            amountCents: row.amountCents,
            fundId,
            costCenterId,
            competenceYear,
            competenceMonth,
          },
        },
      });

      if (expenseId) {
        await tx.auditLog.create({ data: {
          ...pilot,
          actorUserId: actor.userId,
          action: "ledger.entry.submit",
          resourceType: "ledger_entry",
          resourceId: row.id,
          metadata: { approvalStage: "PASTOR", treasuryAction: "expense_registration" },
        } });
      }

      return this.toEntryDto(row);
    }).catch(async (error: unknown) => {
      if (!expenseId || !error || typeof error !== "object" || !("code" in error) || error.code !== "P2002") throw error;
      const existing = await this.prisma.ledgerEntry.findFirst({
        where: { ...pilot, id: expenseId, createdByUserId: actor.userId },
        include: { lines: { include: { account: { select: { type: true, code: true } } } } },
      });
      if (existing && existing.description === description && existing.entryDate.getTime() === entryDate.getTime()
        && existing.costCenterId === costCenterId && existing.lines.length === input.lines.length
        && input.lines.every(line => existing.lines.some(saved => saved.accountId === line.accountId
          && saved.side === line.side && saved.amountCents === line.amountCents))) return this.toEntryDto(existing);
      throw new ConflictException("Este envio já foi usado. Atualize a Tesouraria e confira a despesa antes de tentar novamente.");
    });
  }

  async getEntry(actor: AuthUser, entryId: string) {
    const pilot = await this.requireFinance(actor);
    const row = await this.requireEntryInPilot(pilot, entryId);
    return this.toEntryDto(row);
  }

  async submitEntry(actor: AuthUser, entryId: string) {
    const pilot = await this.requireFinance(actor);
    const row = await this.requireEntryInPilot(pilot, entryId);
    if (row.status !== "DRAFT" && row.status !== "REJECTED") {
      throw new ConflictException({
        code: "LEDGER_ENTRY_NOT_SUBMITTABLE",
        message: "Só DRAFT/REJECTED podem ser submetidos",
      });
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.ledgerEntry.update({
        where: { id: entryId },
        data: {
          status: "PENDING_APPROVAL",
          submittedAt: new Date(),
          firstApprovedByUserId: null,
          firstApprovedAt: null,
          secondApprovedByUserId: null,
          secondApprovedAt: null,
          rejectedByUserId: null,
          rejectedAt: null,
          rejectionReason: null,
        },
        include: { lines: true },
      });

      await tx.auditLog.create({
        data: {
          actorUserId: actor.userId,
          action: "ledger.entry.submit",
          resourceType: "ledger_entry",
          resourceId: entryId,
          organizationId: pilot.organizationId,
          churchId: pilot.churchId,
        },
      });

      return this.toEntryDto(updated);
    });
  }

  async approveEntry(actor: AuthUser, entryId: string) {
    const pilot = await this.pilot.getPilotChurch();
    const scope = { organizationId: pilot.organizationId, churchId: pilot.churchId };
    const row = await this.requireEntryInPilot(scope, entryId);
    const specialExpense = this.isExpenseForPastor(row.lines);
    if (specialExpense) {
      const requiredRole = row.firstApprovedByUserId ? ROLE_CODES.PASTOR : ROLE_CODES.TESOURARIA;
      if ((actor.churchId && actor.churchId !== scope.churchId)
        || (actor.organizationId && actor.organizationId !== scope.organizationId)
        || !hasAccess(actor.grants, { ...scope, roleCodes: [requiredRole] })) {
        throw new ForbiddenException(row.firstApprovedByUserId
          ? "A aprovação final desta despesa pertence ao pastor da congregação."
          : "A primeira aprovação desta despesa pertence à tesouraria.");
      }
    } else {
      await this.requireFinance(actor);
    }
    if (row.status !== "PENDING_APPROVAL") {
      throw new ConflictException({
        code: "LEDGER_ENTRY_NOT_PENDING",
        message: "Entrada não está pendente de aprovação",
      });
    }

    const stage = nextDualApprovalStage({
      actorUserId: actor.userId,
      createdByUserId: row.createdByUserId,
      firstApprovedByUserId: row.firstApprovedByUserId,
    });
    if (!stage.ok) {
      throw new ConflictException({
        code: stage.code,
        message: "Dupla aprovação inválida para este ator",
      });
    }

    try {
      return await this.prisma.$transaction(async (tx) => {
        if (stage.stage === "SECOND") await this.assertPendingSettlementFunds(tx, pilot, row);
        const data =
          stage.stage === "FIRST"
            ? {
                firstApprovedByUserId: actor.userId,
                firstApprovedAt: new Date(),
              }
            : {
                secondApprovedByUserId: actor.userId,
                secondApprovedAt: new Date(),
                status: "APPROVED" as const,
              };

        const updated = await tx.ledgerEntry.update({
          where: { id: entryId, status: "PENDING_APPROVAL", firstApprovedByUserId: row.firstApprovedByUserId },
          data,
          include: { lines: true },
        });

        if (stage.stage === "SECOND" && row.reversalOfEntryId) {
          await tx.ledgerEntry.update({
            where: { id: row.reversalOfEntryId, status: "APPROVED" },
            data: { status: "REVERSED" },
          });
        }

        await tx.auditLog.create({
          data: {
            actorUserId: actor.userId,
            action:
              stage.stage === "FIRST"
                ? "ledger.entry.approve.first"
                : "ledger.entry.approve.second",
            resourceType: "ledger_entry",
            resourceId: entryId,
            organizationId: pilot.organizationId,
            churchId: pilot.churchId,
          },
        });

        return this.toEntryDto(updated);
      }, { isolationLevel: "Serializable" });
    } catch (error) {
      if (error && typeof error === "object" && "code" in error && (error.code === "P2025" || error.code === "P2034")) {
        throw new ConflictException("Outro movimento foi registrado. Atualize o extrato antes de aprovar.");
      }
      throw error;
    }
  }

  private async assertPendingSettlementFunds(
    tx: Prisma.TransactionClient,
    pilot: PilotScope,
    row: { costCenterId: string | null; lines: Array<{ accountId: string; memo: string | null; side: string; amountCents: number }> },
  ) {
    const origin = row.lines.find(line => line.side === "CREDIT" && line.memo === "Tesouraria · baixa da pendência");
    if (!origin) return;
    const account = await tx.ledgerAccount.findFirst({
      where: { id: origin.accountId, ...pilot, type: "ASSET", code: { in: ["1.2.20.01", "1.2.20.02"] } },
      select: { id: true },
    });
    if (!account) throw new BadRequestException("Conta de origem inválida para esta baixa.");
    const totals = await tx.ledgerEntryLine.groupBy({
      by: ["side"],
      where: {
        accountId: origin.accountId,
        entry: { ...pilot, costCenterId: row.costCenterId, status: { in: ["APPROVED", "REVERSED"] } },
      },
      _sum: { amountCents: true },
    });
    const balance = totals.reduce((sum, item) =>
      sum + (item.side === "DEBIT" ? 1 : -1) * (item._sum.amountCents ?? 0), 0);
    if (origin.amountCents > balance) throw new ConflictException("O valor da baixa ultrapassa o saldo em aberto neste centro de custo.");
  }

  async rejectEntry(
    actor: AuthUser,
    entryId: string,
    reason?: string,
  ) {
    const cleaned = reason?.trim() ?? "";
    if (cleaned.length < 6 || cleaned.length > 500) {
      throw new BadRequestException("Informe o motivo da devolução com pelo menos 6 caracteres.");
    }
    const { organizationId, churchId } = await this.pilot.getPilotChurch();
    const pilot = { organizationId, churchId };
    const row = await this.requireEntryInPilot(pilot, entryId);
    const expense = this.isExpenseForPastor(row.lines);
    const required = expense && row.firstApprovedByUserId ? ROLE_CODES.PASTOR : ROLE_CODES.TESOURARIA;
    if ((actor.churchId && actor.churchId !== churchId) ||
        (actor.organizationId && actor.organizationId !== organizationId) ||
        !hasAccess(actor.grants, { ...pilot, roleCodes: [required] })) {
      throw new ForbiddenException("Sem permissão para decidir nesta etapa da despesa.");
    }
    if (expense && (row.createdByUserId === actor.userId || row.firstApprovedByUserId === actor.userId)) {
      throw new ForbiddenException("A decisão precisa ser registrada por outro responsável.");
    }
    if (row.status !== "PENDING_APPROVAL") {
      throw new ConflictException({
        code: "LEDGER_ENTRY_NOT_PENDING",
        message: "Entrada não está pendente de aprovação",
      });
    }

    try {
      return await this.prisma.$transaction(async (tx) => {
        const updated = await tx.ledgerEntry.update({
          where: { id: entryId, status: "PENDING_APPROVAL", firstApprovedByUserId: row.firstApprovedByUserId },
          data: {
            status: "REJECTED",
            rejectedByUserId: actor.userId,
            rejectedAt: new Date(),
            rejectionReason: cleaned,
          },
          include: { lines: true },
        });

        await tx.auditLog.create({
          data: {
            actorUserId: actor.userId,
            action: "ledger.entry.reject",
            resourceType: "ledger_entry",
            resourceId: entryId,
            organizationId: pilot.organizationId,
            churchId: pilot.churchId,
          },
        });

        return this.toEntryDto(updated);
      });
    } catch (error) {
      if (error && typeof error === "object" && "code" in error && error.code === "P2025") {
        throw new ConflictException("A despesa já mudou de etapa. Atualize a lista antes de decidir.");
      }
      throw error;
    }
  }

  async reverseEntry(actor: AuthUser, entryId: string) {
    const pilot = await this.requireFinance(actor);
    // O estorno segue a mesma dupla aprovação de qualquer lançamento: nasce
    // pendente e o original só vira REVERSED na segunda aprovação. A trava
    // fica dentro da transação para duas sessões não criarem dois estornos.
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT id FROM ledger_entries WHERE id = ${entryId} AND church_id = ${pilot.churchId} FOR UPDATE`;
      const row = await tx.ledgerEntry.findFirst({
        where: { ...pilot, id: entryId },
        include: { lines: true, reversedBy: { select: { id: true } } },
      });
      if (!row) throw new NotFoundException("Lançamento não encontrado.");
      if (row.status !== "APPROVED") {
        throw new ConflictException({
          code: "LEDGER_ENTRY_NOT_APPROVED",
          message: "Só lançamentos APPROVED podem ser estornados",
        });
      }
      if (row.reversedBy || row.reversalOfEntryId) {
        throw new ConflictException({
          code: "LEDGER_ENTRY_ALREADY_REVERSED",
          message: "Lançamento já estornado",
        });
      }

      if ((await this.approvedPayablePayments(tx, pilot, [entryId])).has(entryId)) {
        throw new ConflictException("Estorne o pagamento antes de estornar a conta a pagar.");
      }
      const reversal = await tx.ledgerEntry.create({
        data: {
          organizationId: pilot.organizationId,
          churchId: pilot.churchId,
          entryDate: new Date(),
          description: `Estorno de ${row.id}: ${row.description}`,
          status: "PENDING_APPROVAL",
          amountCents: row.amountCents,
          costCenterId: row.costCenterId,
          fundId: row.fundId,
          createdByUserId: actor.userId,
          submittedAt: new Date(),
          reversalOfEntryId: row.id,
          lines: {
            create: row.lines.map((l) => ({
              accountId: l.accountId,
              side: l.side === "DEBIT" ? "CREDIT" : "DEBIT",
              amountCents: l.amountCents,
              memo: `estorno:${l.id}`,
            })),
          },
        },
        include: { lines: true },
      });

      await tx.auditLog.create({
        data: {
          actorUserId: actor.userId,
          action: "ledger.entry.reverse",
          resourceType: "ledger_entry",
          resourceId: row.id,
          organizationId: pilot.organizationId,
          churchId: pilot.churchId,
          metadata: { reversalId: reversal.id },
        },
      });

      return this.toEntryDto(reversal);
    });
  }

  // —— Extratos bancários ——

  async listImports(actor: AuthUser, bankStatementsOnly = false) {
    const pilot = await this.requireFinance(actor, bankStatementsOnly ? "read" : "write");
    const batches = await this.prisma.bankImportBatch.findMany({
      where: {
        organizationId: pilot.organizationId,
        churchId: pilot.churchId,
        ...(bankStatementsOnly ? { accountId: { not: null } } : {}),
      },
      orderBy: { createdAt: "desc" },
      include: { lines: !bankStatementsOnly },
    });
    return {
      churchId: pilot.churchId,
      batches: batches.map((b) => this.toImportDto(b)),
    };
  }

  async uploadBankStatement(
    actor: AuthUser,
    accountId: string,
    file?: { originalname: string; buffer: Buffer },
    format: "OFX" | "CSV" = "OFX",
  ) {
    const pilot = await this.requireFinance(actor, "import-statements");
    if (typeof accountId !== "string" || !accountId.trim()) {
      throw new BadRequestException("Selecione a conta bancária do extrato.");
    }
    const account = await this.requireAccountInPilot(pilot, accountId.trim());
    if (!isBankStatementAccount(account)) {
      throw new BadRequestException("Selecione uma conta bancária ativa.");
    }
    if (format === "CSV" && !isMercadoPagoStatementAccount(account)) {
      throw new BadRequestException("Selecione uma conta ativa do Mercado Pago.");
    }
    if (!file?.buffer?.length || !(format === "CSV" ? /\.csv$/i : /\.ofx$/i).test(file.originalname)) {
      throw new BadRequestException(format === "CSV" ? "Selecione o relatório de liberações em CSV." : "Selecione um arquivo .ofx exportado pelo banco.");
    }

    let content = file.buffer.toString("utf8");
    if (content.includes("\uFFFD")) {
      content = new TextDecoder("windows-1252").decode(file.buffer);
    }
    const parsed = format === "CSV" ? await parseMercadoPagoReleases(content) : this.readBankOfx(content);
    const fileHash = createHash("sha256").update(file.buffer).digest("hex");
    try {
      return await this.saveBankImport(actor, pilot, {
        format, filename: file.originalname, adapter: "FILE", status: "PARSED",
        stubNote: null, parsed, accountId: account.id, fileHash,
      });
    } catch (error) {
      if ((error as { code?: string } | null)?.code !== "P2002") throw error;
      const existing = await this.prisma.bankImportBatch.findUnique({
        where: { churchId_accountId_fileHash: { churchId: pilot.churchId, accountId: account.id, fileHash } },
        include: { lines: true },
      });
      if (!existing) throw error;
      return { ...this.toImportDto(existing), alreadyImported: true };
    }
  }

  private readBankOfx(content: string) {
    const result = parseOfxLines(content, true);
    const accountStatements = content.match(/<STMTRS\s*>/gi);
    const currencies = [...content.matchAll(/<CURDEF>\s*([A-Z]{3})/gi)];
    if (!/<OFX\s*>/i.test(content) || !result.ok || (accountStatements?.length ?? 0) > 1 ||
        /<CCSTMTRS\s*>/i.test(content) || currencies.some(([, currency]) => currency.toUpperCase() !== "BRL")) {
      throw new BadRequestException("O OFX precisa conter movimentos válidos de uma única conta em reais.");
    }
    return result.lines;
  }

  async createImport(
    actor: AuthUser,
    input: {
      format: string;
      filename: string;
      textContent?: string;
      adapter?: string;
    },
  ) {
    const pilot = await this.requireFinance(actor);
    const format = this.requireImportFormat(input.format);
    const filename = input.filename?.trim();
    if (!filename) {
      throw new BadRequestException("filename é obrigatório");
    }
    let adapter: BankImportAdapterCode = "FILE";
    try {
      adapter = requireBankAdapter(input.adapter);
    } catch {
      throw new BadRequestException({
        code: "INVALID_BANK_ADAPTER",
        message: `adapter inválido — use ${BANK_IMPORT_ADAPTERS.join("|")}`,
      });
    }

    let stubNote: string;
    let parsed: Array<{
      postedAt: string;
      amountCents: number;
      description: string;
      externalRef: string | null;
    }> = [];
    let status: "PARSED" | "PARSED_STUB" | "META_ONLY" | "FAILED" = "PARSED_STUB";

    if (format === "CSV") {
      stubNote = "CSV sintético — parser mínimo date,amountCents,description";
      if (input.textContent?.trim()) {
        parsed = parseSyntheticCsvLines(input.textContent);
        if (!parsed.length) {
          status = "FAILED";
          stubNote = "CSV sem linhas válidas";
        } else {
          status = "PARSED";
        }
      } else {
        stubNote = "CSV recebido sem conteúdo — lote vazio (stub)";
        status = "PARSED_STUB";
      }
    } else if (format === "OFX") {
      if (!input.textContent?.trim()) {
        status = "FAILED";
        stubNote = "OFX sem textContent — parser real exige payload SGML/XML";
        parsed = [];
      } else {
        const ofx = parseOfxLines(input.textContent);
        if (!ofx.ok) {
          status = "FAILED";
          stubNote = `OFX parse falhou (${ofx.reason ?? "UNKNOWN"})`;
          parsed = [];
        } else {
          status = "PARSED";
          stubNote = `OFX parseado (${adapter}) — ${ofx.lines.length} linha(s); sem postagem automática`;
          parsed = ofx.lines;
        }
      }
    } else {
      // PDF_META — limitação honesta: sem OCR/tabela nesta fatia.
      status = "META_ONLY";
      parsed = [];
      const metaHint = input.textContent?.trim()?.slice(0, 200) || null;
      stubNote = metaHint
        ? `PDF_META: somente metadados (META_ONLY). Extrato tabular/OCR fora de escopo. hint=${metaHint}`
        : "PDF_META: somente metadados do arquivo (META_ONLY) — 0 linhas; OCR/tabela não implementados";
    }

    const fileHash = input.textContent?.trim()
      ? createHash("sha256").update(input.textContent).digest("hex")
      : undefined;
    const duplicate = await this.findTextImportDuplicate(pilot, format, fileHash);
    if (duplicate) {
      return { ...this.toImportDto(duplicate), alreadyImported: true as const, skippedLineCount: 0 };
    }

    return this.saveBankImport(actor, pilot, { format, filename, adapter, status, stubNote, parsed, fileHash });
  }

  private saveBankImport(actor: AuthUser, pilot: PilotScope, input: {
    format: BankImportFormatCode;
    filename: string;
    adapter: BankImportAdapterCode;
    status: "PARSED" | "PARSED_STUB" | "META_ONLY" | "FAILED";
    stubNote: string | null;
    parsed: Array<{ postedAt: string; amountCents: number; description: string; externalRef: string | null }>;
    accountId?: string;
    fileHash?: string;
  }) {
    const { format, filename, adapter, status, stubNote, accountId, fileHash } = input;
    return this.prisma.$transaction(async (tx) => {
      if (fileHash && !accountId && typeof tx.$executeRaw === "function") {
        const lock = "bank-import-text:" + fileHash;
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lock}, 0))`;
      }
      if (fileHash && !accountId && typeof tx.bankImportBatch.findFirst === "function") {
        const prior = await tx.bankImportBatch.findFirst({
          where: {
            organizationId: pilot.organizationId,
            churchId: pilot.churchId,
            format,
            fileHash,
            accountId: null,
          },
          include: { lines: true },
        });
        if (prior?.fileHash === fileHash && prior.format === format &&
            prior.organizationId === pilot.organizationId && prior.churchId === pilot.churchId) {
          return { ...this.toImportDto(prior), alreadyImported: true as const, skippedLineCount: 0 };
        }
      }
      let parsed = input.parsed;
      let existing: Array<{ postedAt: string; amountCents: number; description: string; externalRef: string | null }> = [];
      if (accountId) {
        const lock = "bank-import:" + accountId;
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lock}, 0))`;
        const stored = await tx.bankStatementLine.findMany({
          where: { batch: { accountId, churchId: pilot.churchId } },
          select: { externalRef: true, postedAt: true, amountCents: true, description: true },
        });
        existing = stored.map(line => ({
          postedAt: line.postedAt.toISOString(),
          amountCents: line.amountCents,
          description: line.description,
          externalRef: line.externalRef,
        }));
      }
      const unique = dedupeStatementLines(parsed, existing);
      parsed = unique.kept;
      const batch = await tx.bankImportBatch.create({
        data: {
          organizationId: pilot.organizationId,
          churchId: pilot.churchId,
          format,
          status,
          adapter,
          accountId,
          fileHash,
          filename,
          stubNote,
          lineCount: parsed.length,
          createdByUserId: actor.userId,
          lines: {
            create: parsed.map((p) => ({
              postedAt: this.parseLooseDate(p.postedAt),
              amountCents: p.amountCents,
              description: p.description,
              externalRef: p.externalRef,
              matchStatus: "UNMATCHED" as const,
            })),
          },
        },
        include: { lines: true },
      });

      await tx.auditLog.create({
        data: {
          actorUserId: actor.userId,
          action: "ledger.import.create",
          resourceType: "bank_import_batch",
          resourceId: batch.id,
          organizationId: pilot.organizationId,
          churchId: pilot.churchId,
          metadata: {
            format,
            status,
            adapter,
            accountId,
            lineCount: batch.lineCount,
            skippedLineCount: input.parsed.length - parsed.length,
            liveBankApi: false,
          },
        },
      });

      return { ...this.toImportDto(batch), skippedLineCount: input.parsed.length - parsed.length, alreadyImported: false as const };
    });
  }

  async getImport(actor: AuthUser, batchId: string) {
    const pilot = await this.requireFinance(actor, "read");
    const batch = await this.prisma.bankImportBatch.findFirst({
      where: {
        id: batchId,
        organizationId: pilot.organizationId,
        churchId: pilot.churchId,
        ...(!canAccessFinance(actor.grants, pilot) ? { accountId: { not: null } } : {}),
      },
      include: { lines: true },
    });
    if (!batch) {
      throw new NotFoundException("Lote de importação não encontrado");
    }
    return this.toImportDto(batch);
  }

  // —— Conciliação ——

  async listReconciliations(actor: AuthUser) {
    const pilot = await this.requireFinance(actor, "read");
    const rows = await this.prisma.reconciliation.findMany({
      where: {
        organizationId: pilot.organizationId,
        churchId: pilot.churchId,
      },
      orderBy: { periodStart: "desc" },
    });
    return {
      churchId: pilot.churchId,
      reconciliations: rows.map((r) => this.toReconciliationDto(r)),
    };
  }

  async createReconciliation(
    actor: AuthUser,
    input: {
      title: string;
      periodStart: string;
      periodEnd: string;
      notes?: string;
    },
  ) {
    const pilot = await this.requireFinance(actor);
    const title = input.title?.trim();
    if (!title) {
      throw new BadRequestException("title é obrigatório");
    }
    const periodStart = this.parseDateOnly(input.periodStart, "periodStart");
    const periodEnd = this.parseDateOnly(input.periodEnd, "periodEnd");
    if (periodEnd.getTime() < periodStart.getTime()) {
      throw new BadRequestException("periodEnd deve ser ≥ periodStart");
    }

    return this.prisma.$transaction(async (tx) => {
      const row = await tx.reconciliation.create({
        data: {
          organizationId: pilot.organizationId,
          churchId: pilot.churchId,
          title,
          periodStart,
          periodEnd,
          notes: input.notes?.trim() || null,
          createdByUserId: actor.userId,
          status: "OPEN",
        },
      });

      await tx.auditLog.create({
        data: {
          actorUserId: actor.userId,
          action: "ledger.reconciliation.create",
          resourceType: "reconciliation",
          resourceId: row.id,
          organizationId: pilot.organizationId,
          churchId: pilot.churchId,
          metadata: {
            periodStart: input.periodStart,
            periodEnd: input.periodEnd,
          },
        },
      });

      return this.toReconciliationDto(row);
    });
  }

  async getReconciliation(actor: AuthUser, reconciliationId: string) {
    const pilot = await this.requireFinance(actor);
    const row = await this.requireReconciliationInPilot(
      pilot,
      reconciliationId,
    );
    return this.toReconciliationDto(row);
  }

  async submitReconciliation(actor: AuthUser, reconciliationId: string) {
    const pilot = await this.requireFinance(actor);
    const row = await this.requireReconciliationInPilot(
      pilot,
      reconciliationId,
    );
    if (row.status !== "OPEN") {
      throw new ConflictException({
        code: "RECONCILIATION_NOT_OPEN",
        message: "Só OPEN pode ir para aprovação",
      });
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.reconciliation.update({
        where: { id: reconciliationId },
        data: {
          status: "PENDING_APPROVAL",
          firstApprovedByUserId: null,
          firstApprovedAt: null,
          secondApprovedByUserId: null,
          secondApprovedAt: null,
        },
      });

      await tx.auditLog.create({
        data: {
          actorUserId: actor.userId,
          action: "ledger.reconciliation.submit",
          resourceType: "reconciliation",
          resourceId: reconciliationId,
          organizationId: pilot.organizationId,
          churchId: pilot.churchId,
        },
      });

      return this.toReconciliationDto(updated);
    });
  }

  async approveReconciliation(actor: AuthUser, reconciliationId: string) {
    const pilot = await this.requireFinance(actor);
    const row = await this.requireReconciliationInPilot(
      pilot,
      reconciliationId,
    );
    if (row.status !== "PENDING_APPROVAL") {
      throw new ConflictException({
        code: "RECONCILIATION_NOT_PENDING",
        message: "Conciliação não está pendente",
      });
    }

    const stage = nextDualApprovalStage({
      actorUserId: actor.userId,
      createdByUserId: row.createdByUserId,
      firstApprovedByUserId: row.firstApprovedByUserId,
    });
    if (!stage.ok) {
      throw new ConflictException({
        code: stage.code,
        message: "Dupla aprovação inválida para este ator",
      });
    }

    return this.prisma.$transaction(async (tx) => {
      const data =
        stage.stage === "FIRST"
          ? {
              firstApprovedByUserId: actor.userId,
              firstApprovedAt: new Date(),
            }
          : {
              secondApprovedByUserId: actor.userId,
              secondApprovedAt: new Date(),
              status: "APPROVED" as const,
            };

      const updated = await tx.reconciliation.update({
        where: { id: reconciliationId },
        data,
      });

      await tx.auditLog.create({
        data: {
          actorUserId: actor.userId,
          action:
            stage.stage === "FIRST"
              ? "ledger.reconciliation.approve.first"
              : "ledger.reconciliation.approve.second",
          resourceType: "reconciliation",
          resourceId: reconciliationId,
          organizationId: pilot.organizationId,
          churchId: pilot.churchId,
        },
      });

      return this.toReconciliationDto(updated);
    });
  }

  async closeReconciliation(actor: AuthUser, reconciliationId: string) {
    const pilot = await this.requireFinance(actor);
    const row = await this.requireReconciliationInPilot(
      pilot,
      reconciliationId,
    );
    if (row.status !== "APPROVED") {
      throw new ConflictException({
        code: "RECONCILIATION_NOT_APPROVED",
        message: "Só APPROVED pode fechar",
      });
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.reconciliation.update({
        where: { id: reconciliationId },
        data: { status: "CLOSED", closedAt: new Date() },
      });

      await tx.auditLog.create({
        data: {
          actorUserId: actor.userId,
          action: "ledger.reconciliation.close",
          resourceType: "reconciliation",
          resourceId: reconciliationId,
          organizationId: pilot.organizationId,
          churchId: pilot.churchId,
        },
      });

      return this.toReconciliationDto(updated);
    });
  }

  // —— Matching BankStatementLine ↔ LedgerEntry ——

  async matchBankLine(
    actor: AuthUser,
    lineId: string,
    input: { entryId: string; reconciliationId?: string },
  ) {
    const pilot = await this.requireFinance(actor);
    const entryId = input.entryId?.trim();
    if (!entryId) {
      throw new BadRequestException("entryId é obrigatório");
    }

    const line = await this.requireBankLineInPilot(pilot, lineId);
    if (line.matchStatus === "IGNORED") {
      throw new ConflictException({
        code: "BANK_LINE_IGNORED",
        message: "Linha IGNORED não pode ser casada",
      });
    }
    if (
      line.matchStatus === "MATCHED" &&
      line.matchedEntryId &&
      line.matchedEntryId !== entryId
    ) {
      throw new ConflictException({
        code: "BANK_LINE_ALREADY_MATCHED",
        message: "Linha já casada com outro lançamento — faça unmatch antes",
      });
    }

    const entry = await this.requireEntryInPilot(pilot, entryId);
    if (line.batch.accountId) {
      const bankAmount = entry.lines.reduce((total, part) => {
        if (part.accountId !== line.batch.accountId) return total;
        return total + (part.side === "DEBIT" ? part.amountCents : -part.amountCents);
      }, 0);
      if (entry.status !== "APPROVED" || bankAmount !== line.amountCents) {
        throw new ConflictException("O lançamento precisa estar aprovado e ter o mesmo movimento na conta do extrato.");
      }
    } else if (Math.abs(line.amountCents) !== Math.abs(entry.amountCents)) {
      throw new ConflictException({
        code: "BANK_LINE_AMOUNT_MISMATCH",
        message:
          "amountCents da linha e do lançamento devem coincidir (valor absoluto)",
      });
    }

    if (!line.batch.accountId) await this.requireAvailableBankMatch(this.prisma, lineId, entryId);

    let reconciliationId: string | null = input.reconciliationId?.trim() || null;
    if (reconciliationId) {
      const rec = await this.requireReconciliationInPilot(
        pilot,
        reconciliationId,
      );
      if (rec.status === "CLOSED") {
        throw new ConflictException({
          code: "RECONCILIATION_CLOSED",
          message: "Não é possível casar linhas em conciliação CLOSED",
        });
      }
    } else if (entry.reconciliationId) {
      reconciliationId = entry.reconciliationId;
    }

    return this.prisma.$transaction(async (tx) => {
      if (line.batch.accountId) {
        const lock = "bank-match:" + line.batch.accountId + ":" + entryId;
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lock}, 0))`;
        await this.requireAvailableBankMatch(tx, lineId, entryId, line.batch.accountId);
      }
      const updated = await tx.bankStatementLine.update({
        where: {
          id: lineId,
          ...(line.batch.accountId ? {
            OR: [{ matchStatus: { in: ["UNMATCHED", "SUGGESTED"] } }, { matchStatus: "MATCHED", matchedEntryId: entryId }],
          } : {}),
        },
        data: {
          matchStatus: "MATCHED",
          matchedEntryId: entryId,
        },
      }).catch((error: unknown) => {
        if (line.batch.accountId && (error as { code?: string } | null)?.code === "P2025") {
          throw new ConflictException("Este movimento já recebeu outro vínculo. Atualize o extrato.");
        }
        throw error;
      });

      if (reconciliationId && entry.reconciliationId !== reconciliationId) {
        await tx.ledgerEntry.update({
          where: { id: entryId },
          data: { reconciliationId },
        });
      }

      await tx.auditLog.create({
        data: {
          actorUserId: actor.userId,
          action: "ledger.bank_line.match",
          resourceType: "bank_statement_line",
          resourceId: lineId,
          organizationId: pilot.organizationId,
          churchId: pilot.churchId,
          metadata: {
            entryId,
            reconciliationId,
            amountCents: line.amountCents,
          },
        },
      });

      return this.toBankLineDto(updated);
    });
  }

  private async requireAvailableBankMatch(
    db: Pick<Prisma.TransactionClient, "bankStatementLine">,
    lineId: string,
    entryId: string,
    accountId?: string,
  ) {
    const otherMatch = await db.bankStatementLine.findFirst({
      where: {
        matchedEntryId: entryId,
        id: { not: lineId },
        matchStatus: "MATCHED",
        ...(accountId ? { batch: { OR: [{ accountId }, { accountId: null }] } } : {}),
      },
      select: { id: true },
    });
    if (otherMatch) {
      throw new ConflictException({
        code: "LEDGER_ENTRY_ALREADY_MATCHED",
        message: "Este lançamento já está vinculado a outro movimento do extrato.",
      });
    }
  }

  async unmatchBankLine(actor: AuthUser, lineId: string) {
    const pilot = await this.requireFinance(actor);
    const line = await this.requireBankLineInPilot(pilot, lineId);

    if (line.matchStatus !== "MATCHED" && line.matchStatus !== "SUGGESTED") {
      throw new ConflictException({
        code: "BANK_LINE_NOT_MATCHED",
        message: "Só MATCHED/SUGGESTED podem ser desfeitos",
      });
    }

    if (line.matchedEntryId) {
      const entry = await this.prisma.ledgerEntry.findFirst({
        where: {
          id: line.matchedEntryId,
          organizationId: pilot.organizationId,
          churchId: pilot.churchId,
        },
        select: { reconciliationId: true },
      });
      if (entry?.reconciliationId) {
        const rec = await this.prisma.reconciliation.findFirst({
          where: { id: entry.reconciliationId },
          select: { status: true },
        });
        if (rec?.status === "CLOSED") {
          throw new ConflictException({
            code: "RECONCILIATION_CLOSED",
            message: "Não é possível desfazer match de conciliação CLOSED",
          });
        }
      }
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.bankStatementLine.update({
        where: { id: lineId },
        data: {
          matchStatus: "UNMATCHED",
          matchedEntryId: null,
        },
      });

      await tx.auditLog.create({
        data: {
          actorUserId: actor.userId,
          action: "ledger.bank_line.unmatch",
          resourceType: "bank_statement_line",
          resourceId: lineId,
          organizationId: pilot.organizationId,
          churchId: pilot.churchId,
          metadata: {
            previousEntryId: line.matchedEntryId,
            previousStatus: line.matchStatus,
          },
        },
      });

      return this.toBankLineDto(updated);
    });
  }

  // —— Fundos / centros de custo (RF-016) ——

  async listFunds(actor: AuthUser) {
    const pilot = await this.requireFinance(actor);
    const rows = await this.prisma.fund.findMany({
      where: {
        organizationId: pilot.organizationId,
        churchId: pilot.churchId,
      },
      orderBy: { code: "asc" },
    });
    return {
      churchId: pilot.churchId,
      funds: rows.map((r) => this.toFundDto(r)),
    };
  }

  async createFund(
    actor: AuthUser,
    input: { code: string; name: string },
  ) {
    const pilot = await this.requireFinance(actor);
    const code = input.code?.trim();
    const name = input.name?.trim();
    if (!code || !name) {
      throw new BadRequestException("code e name são obrigatórios");
    }
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.fund.findUnique({
        where: { churchId_code: { churchId: pilot.churchId, code } },
      });
      if (existing) {
        throw new ConflictException({
          code: "FUND_CODE_EXISTS",
          message: "Código de fundo já existe",
        });
      }
      const row = await tx.fund.create({
        data: {
          organizationId: pilot.organizationId,
          churchId: pilot.churchId,
          code,
          name,
        },
      });
      await tx.auditLog.create({
        data: {
          actorUserId: actor.userId,
          action: "ledger.fund.create",
          resourceType: "fund",
          resourceId: row.id,
          organizationId: pilot.organizationId,
          churchId: pilot.churchId,
          metadata: { code },
        },
      });
      return this.toFundDto(row);
    });
  }

  async patchFund(
    actor: AuthUser,
    fundId: string,
    input: { name?: string; active?: boolean },
  ) {
    const pilot = await this.requireFinance(actor);
    await this.requireFundInPilot(pilot, fundId);
    const row = await this.prisma.fund.update({
      where: { id: fundId },
      data: {
        ...(input.name !== undefined ? { name: input.name.trim() } : {}),
        ...(input.active !== undefined ? { active: input.active } : {}),
      },
    });
    await this.prisma.auditLog.create({
      data: {
        actorUserId: actor.userId,
        action: "ledger.fund.patch",
        resourceType: "fund",
        resourceId: row.id,
        organizationId: pilot.organizationId,
        churchId: pilot.churchId,
        metadata: { active: row.active },
      },
    });
    return this.toFundDto(row);
  }

  async listCostCenters(actor: AuthUser) {
    const pilot = await this.requireFinance(actor, "read");
    const rows = await this.prisma.costCenter.findMany({
      where: {
        organizationId: pilot.organizationId,
        churchId: pilot.churchId,
      },
      orderBy: { code: "asc" },
    });
    return {
      churchId: pilot.churchId,
      costCenters: rows.map((r) => this.toCostCenterDto(r)),
    };
  }

  async listMinistryCostCenterOptions(actor: AuthUser) {
    const scope = await this.requireFinance(actor);
    const [ministries, centers] = await Promise.all([
      this.prisma.ministry.findMany({
        where: scope, select: { id: true, name: true, slug: true }, orderBy: { name: "asc" },
      }),
      this.prisma.costCenter.findMany({ where: scope, select: { code: true } }),
    ]);
    const configured = new Set(centers.map((center) => center.code));
    return { ministries: ministries.flatMap(({ id, name, slug }) =>
      configured.has(`MIN:${id}`) || configured.has(slug) ? [] : [{ id, name }],
    ) };
  }

  async configureMinistryCostCenter(actor: AuthUser, ministryId: string) {
    const scope = await this.requireFinance(actor);
    const ministry = await requireMinistryInPilot(this.prisma, ministryId, scope, "notFound");
    const code = `MIN:${ministry.id}`;
    const existing = await this.prisma.costCenter.findFirst({
      where: { ...scope, code: { in: [code, ministry.slug] } },
    });
    if (existing) return this.toCostCenterDto(existing);
    try {
      return await this.createCostCenter(actor, { code, name: ministry.name });
    } catch (error) {
      // A second request may create the same center while the form is open.
      if (!(error instanceof ConflictException) && (error as { code?: string })?.code !== "P2002") throw error;
      const concurrent = await this.prisma.costCenter.findFirst({ where: { ...scope, code } });
      if (!concurrent) throw error;
      return this.toCostCenterDto(concurrent);
    }
  }

  async createCostCenter(
    actor: AuthUser,
    input: { code: string; name: string },
  ) {
    const pilot = await this.requireFinance(actor);
    const code = input.code?.trim();
    const name = input.name?.trim();
    if (!code || !name) {
      throw new BadRequestException("code e name são obrigatórios");
    }
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.costCenter.findUnique({
        where: { churchId_code: { churchId: pilot.churchId, code } },
      });
      if (existing) {
        throw new ConflictException({
          code: "COST_CENTER_CODE_EXISTS",
          message: "Código de centro de custo já existe",
        });
      }
      const row = await tx.costCenter.create({
        data: {
          organizationId: pilot.organizationId,
          churchId: pilot.churchId,
          code,
          name,
        },
      });
      await tx.auditLog.create({
        data: {
          actorUserId: actor.userId,
          action: "ledger.cost_center.create",
          resourceType: "cost_center",
          resourceId: row.id,
          organizationId: pilot.organizationId,
          churchId: pilot.churchId,
          metadata: { code },
        },
      });
      return this.toCostCenterDto(row);
    });
  }

  async patchCostCenter(
    actor: AuthUser,
    costCenterId: string,
    input: { name?: string; active?: boolean },
  ) {
    const pilot = await this.requireFinance(actor);
    await this.requireCostCenterInPilot(pilot, costCenterId);
    const row = await this.prisma.costCenter.update({
      where: { id: costCenterId },
      data: {
        ...(input.name !== undefined ? { name: input.name.trim() } : {}),
        ...(input.active !== undefined ? { active: input.active } : {}),
      },
    });
    await this.prisma.auditLog.create({
      data: {
        actorUserId: actor.userId,
        action: "ledger.cost_center.patch",
        resourceType: "cost_center",
        resourceId: row.id,
        organizationId: pilot.organizationId,
        churchId: pilot.churchId,
        metadata: { active: row.active },
      },
    });
    return this.toCostCenterDto(row);
  }

  // —— Orçamento + competência (RF-019) ——

  async listBudgets(actor: AuthUser, year?: number) {
    const pilot = await this.requireFinance(actor);
    const rows = await this.prisma.budget.findMany({
      where: {
        organizationId: pilot.organizationId,
        churchId: pilot.churchId,
        ...(year ? { year } : {}),
      },
      orderBy: [{ year: "desc" }, { title: "asc" }],
      include: { lines: true },
    });
    return {
      churchId: pilot.churchId,
      budgets: rows.map((r) => this.toBudgetDto(r)),
    };
  }

  async createBudget(
    actor: AuthUser,
    input: { year: number; title: string; notes?: string },
  ) {
    const pilot = await this.requireFinance(actor);
    const title = input.title?.trim();
    if (!title || !Number.isInteger(input.year)) {
      throw new BadRequestException("year e title são obrigatórios");
    }
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.budget.findUnique({
        where: {
          churchId_year_title: {
            churchId: pilot.churchId,
            year: input.year,
            title,
          },
        },
      });
      if (existing) {
        throw new ConflictException({
          code: "BUDGET_EXISTS",
          message: "Orçamento com mesmo year+title já existe",
        });
      }
      const row = await tx.budget.create({
        data: {
          organizationId: pilot.organizationId,
          churchId: pilot.churchId,
          year: input.year,
          title,
          notes: input.notes?.trim() || null,
          createdByUserId: actor.userId,
        },
        include: { lines: true },
      });
      await tx.auditLog.create({
        data: {
          actorUserId: actor.userId,
          action: "ledger.budget.create",
          resourceType: "budget",
          resourceId: row.id,
          organizationId: pilot.organizationId,
          churchId: pilot.churchId,
          metadata: { year: row.year, title },
        },
      });
      return this.toBudgetDto(row);
    });
  }

  async getBudget(actor: AuthUser, budgetId: string) {
    const pilot = await this.requireFinance(actor);
    const row = await this.requireBudgetInPilot(pilot, budgetId);
    return this.toBudgetDto(row);
  }

  async patchBudget(
    actor: AuthUser,
    budgetId: string,
    input: { status?: string; notes?: string | null },
  ) {
    const pilot = await this.requireFinance(actor);
    const current = await this.requireBudgetInPilot(pilot, budgetId);
    let status: BudgetStatusCode | undefined;
    if (input.status !== undefined) {
      if (!BUDGET_STATUSES.includes(input.status as BudgetStatusCode)) {
        throw new BadRequestException("status de orçamento inválido");
      }
      status = input.status as BudgetStatusCode;
      if (current.status === "CLOSED" && status !== "CLOSED") {
        throw new ConflictException({
          code: "BUDGET_ALREADY_CLOSED",
          message: "Orçamento CLOSED não reabre nesta fatia",
        });
      }
    }
    const row = await this.prisma.budget.update({
      where: { id: budgetId },
      data: {
        ...(status ? { status } : {}),
        ...(input.notes !== undefined
          ? { notes: input.notes?.trim() || null }
          : {}),
      },
      include: { lines: true },
    });
    await this.prisma.auditLog.create({
      data: {
        actorUserId: actor.userId,
        action: "ledger.budget.patch",
        resourceType: "budget",
        resourceId: row.id,
        organizationId: pilot.organizationId,
        churchId: pilot.churchId,
        metadata: { status: row.status },
      },
    });
    return this.toBudgetDto(row);
  }

  async addBudgetLine(
    actor: AuthUser,
    budgetId: string,
    input: {
      accountId: string;
      plannedCents: number;
      fundId?: string;
      costCenterId?: string;
      notes?: string;
    },
  ) {
    const pilot = await this.requireFinance(actor);
    const budget = await this.requireBudgetInPilot(pilot, budgetId);
    if (budget.status === "CLOSED") {
      throw new ConflictException({
        code: "BUDGET_CLOSED",
        message: "Não é possível adicionar linhas a orçamento CLOSED",
      });
    }
    if (!Number.isInteger(input.plannedCents) || input.plannedCents < 0) {
      throw new BadRequestException("plannedCents deve ser ≥ 0");
    }
    await this.requireAccountInPilot(pilot, input.accountId);
    let fundId: string | null = null;
    let costCenterId: string | null = null;
    if (input.fundId) {
      fundId = (await this.requireFundInPilot(pilot, input.fundId)).id;
    }
    if (input.costCenterId) {
      costCenterId = (
        await this.requireCostCenterInPilot(pilot, input.costCenterId)
      ).id;
    }
    const line = await this.prisma.budgetLine.create({
      data: {
        budgetId,
        accountId: input.accountId,
        plannedCents: input.plannedCents,
        fundId,
        costCenterId,
        notes: input.notes?.trim() || null,
      },
    });
    await this.prisma.auditLog.create({
      data: {
        actorUserId: actor.userId,
        action: "ledger.budget.line_add",
        resourceType: "budget_line",
        resourceId: line.id,
        organizationId: pilot.organizationId,
        churchId: pilot.churchId,
        metadata: { budgetId, plannedCents: line.plannedCents },
      },
    });
    const refreshed = await this.requireBudgetInPilot(pilot, budgetId);
    return this.toBudgetDto(refreshed);
  }

  async listPeriods(actor: AuthUser) {
    const pilot = await this.requireFinance(actor);
    const rows = await this.prisma.accountingPeriod.findMany({
      where: {
        organizationId: pilot.organizationId,
        churchId: pilot.churchId,
      },
      orderBy: [{ year: "desc" }, { month: "desc" }],
    });
    return {
      churchId: pilot.churchId,
      periods: rows.map((r) => this.toPeriodDto(r)),
    };
  }

  async openPeriod(
    actor: AuthUser,
    input: { year: number; month: number; notes?: string },
  ) {
    const pilot = await this.requireFinance(actor);
    if (!isValidCompetence(input.year, input.month)) {
      throw new BadRequestException("year/month inválidos");
    }
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.accountingPeriod.findUnique({
        where: {
          churchId_year_month: {
            churchId: pilot.churchId,
            year: input.year,
            month: input.month,
          },
        },
      });
      if (existing) {
        throw new ConflictException({
          code: "PERIOD_EXISTS",
          message: "Período de competência já existe",
        });
      }
      const row = await tx.accountingPeriod.create({
        data: {
          organizationId: pilot.organizationId,
          churchId: pilot.churchId,
          year: input.year,
          month: input.month,
          status: "OPEN",
          notes: input.notes?.trim() || null,
        },
      });
      await tx.auditLog.create({
        data: {
          actorUserId: actor.userId,
          action: "ledger.period.open",
          resourceType: "accounting_period",
          resourceId: row.id,
          organizationId: pilot.organizationId,
          churchId: pilot.churchId,
          metadata: { year: row.year, month: row.month },
        },
      });
      return this.toPeriodDto(row);
    });
  }

  async closePeriod(actor: AuthUser, periodId: string) {
    const pilot = await this.requireFinance(actor);
    const row = await this.requirePeriodInPilot(pilot, periodId);
    if (row.status === "CLOSED") {
      throw new ConflictException({
        code: "PERIOD_ALREADY_CLOSED",
        message: "Período já fechado",
      });
    }
    const updated = await this.prisma.accountingPeriod.update({
      where: { id: periodId },
      data: {
        status: "CLOSED",
        closedAt: new Date(),
        closedByUserId: actor.userId,
      },
    });
    await this.prisma.auditLog.create({
      data: {
        actorUserId: actor.userId,
        action: "ledger.period.close",
        resourceType: "accounting_period",
        resourceId: periodId,
        organizationId: pilot.organizationId,
        churchId: pilot.churchId,
        metadata: { year: updated.year, month: updated.month },
      },
    });
    return this.toPeriodDto(updated);
  }

  // —— Comprovantes / anexos (RF-016) ——

  private async requireAttachmentReader(actor: AuthUser, entryId: string) {
    const pilot = await this.pilot.getPilotChurch();
    const scope = { organizationId: pilot.organizationId, churchId: pilot.churchId };
    if (actor.churchId && actor.churchId !== scope.churchId || actor.organizationId && actor.organizationId !== scope.organizationId) {
      throw new ForbiddenException("Despesa fora da congregação ativa.");
    }
    if (!hasAccess(actor.grants, { ...scope, roleCodes: [ROLE_CODES.PASTOR] }) ||
        hasAccess(actor.grants, { ...scope, roleCodes: [ROLE_CODES.TESOURARIA, ROLE_CODES.PLATFORM_ADMIN] })) {
      const financeScope = await this.requireFinance(actor, "read");
      await this.requireEntryInPilot(financeScope, entryId);
      return financeScope;
    }
    const entry = await this.requireEntryInPilot(pilot, entryId);
    if (!this.isExpenseForPastor(entry.lines) || !entry.firstApprovedByUserId) {
      throw new ForbiddenException("O comprovante ainda não está em revisão pastoral.");
    }
    return pilot;
  }

  async listAttachments(actor: AuthUser, entryId: string) {
    const pilot = await this.requireAttachmentReader(actor, entryId);
    const rows = await this.prisma.ledgerEntryAttachment.findMany({
      where: {
        entryId,
        organizationId: pilot.organizationId,
        churchId: pilot.churchId,
      },
      orderBy: { createdAt: "desc" },
    });
    return {
      entryId,
      attachments: rows.map((r) => this.toAttachmentMeta(r)),
    };
  }

  async uploadAttachment(
    actor: AuthUser,
    entryId: string,
    file: {
      originalname: string;
      mimetype: string;
      buffer: Buffer;
      size: number;
    },
  ) {
    const pilot = await this.requireFinance(actor);
    await this.requireEntryInPilot(pilot, entryId);
    const fileSignature = ATTACHMENT_SIGNATURES.get(file.mimetype);
    if (!fileSignature) {
      throw new BadRequestException(
        "Tipo não permitido — use PDF, JPEG ou PNG",
      );
    }
    if (file.size !== file.buffer.length || file.size <= 0 || file.size > ATTACHMENT_MAX_BYTES) {
      throw new BadRequestException("Arquivo deve ter entre 1 byte e 5 MiB");
    }
    if (!file.buffer.subarray(0, fileSignature.length).equals(fileSignature)) {
      throw new BadRequestException("Conteúdo do arquivo não corresponde ao tipo informado");
    }
    const displayName = sanitizeDisplayName(file.originalname);
    const ext =
      file.mimetype === "application/pdf"
        ? "pdf"
        : file.mimetype === "image/png"
          ? "png"
          : "jpg";
    const storageKey = this.storage.buildLedgerAttachmentKey({
      organizationId: pilot.organizationId,
      churchId: pilot.churchId,
      entryId,
      extension: ext,
    });
    await this.storage.put(storageKey, file.buffer);
    const sha256 = this.storage.contentSha256(file.buffer);
    const row = await this.prisma.ledgerEntryAttachment.create({
      data: {
        entryId,
        organizationId: pilot.organizationId,
        churchId: pilot.churchId,
        uploadedByUserId: actor.userId,
        displayName,
        contentType: file.mimetype,
        byteSize: file.size,
        storageKey,
      },
    });
    await this.prisma.auditLog.create({
      data: {
        actorUserId: actor.userId,
        action: "ledger.attachment.upload",
        resourceType: "ledger_entry_attachment",
        resourceId: row.id,
        organizationId: pilot.organizationId,
        churchId: pilot.churchId,
        metadata: {
          entryId,
          contentType: file.mimetype,
          byteSize: file.size,
          sha256,
        },
      },
    });
    return this.toAttachmentMeta(row);
  }

  async downloadAttachment(
    actor: AuthUser,
    entryId: string,
    attachmentId: string,
  ) {
    const pilot = await this.requireAttachmentReader(actor, entryId);
    const row = await this.prisma.ledgerEntryAttachment.findFirst({
      where: {
        id: attachmentId,
        entryId,
        organizationId: pilot.organizationId,
        churchId: pilot.churchId,
      },
    });
    if (!row) {
      throw new NotFoundException("Anexo não encontrado");
    }
    const bytes = await this.storage.get(row.storageKey);
    await this.prisma.auditLog.create({
      data: {
        actorUserId: actor.userId,
        action: "ledger.attachment.download",
        resourceType: "ledger_entry_attachment",
        resourceId: row.id,
        organizationId: pilot.organizationId,
        churchId: pilot.churchId,
        metadata: { entryId },
      },
    });
    return {
      bytes,
      contentType: row.contentType,
      displayName: row.displayName,
    };
  }

  async removeAttachment(
    actor: AuthUser,
    entryId: string,
    attachmentId: string,
  ) {
    const pilot = await this.requireFinance(actor);
    await this.requireEntryInPilot(pilot, entryId);
    const row = await this.prisma.ledgerEntryAttachment.findFirst({
      where: {
        id: attachmentId,
        entryId,
        organizationId: pilot.organizationId,
        churchId: pilot.churchId,
      },
    });
    if (!row) {
      throw new NotFoundException("Anexo não encontrado");
    }
    await this.prisma.ledgerEntryAttachment.delete({ where: { id: row.id } });
    await this.storage.remove(row.storageKey);
    await this.prisma.auditLog.create({
      data: {
        actorUserId: actor.userId,
        action: "ledger.attachment.delete",
        resourceType: "ledger_entry_attachment",
        resourceId: row.id,
        organizationId: pilot.organizationId,
        churchId: pilot.churchId,
        metadata: { entryId, contentType: row.contentType },
      },
    });
    return { deleted: true as const, id: row.id, entryId };
  }

  // —— helpers ——

  private async requireFinance(actor: AuthUser, action: "read" | "write" | "expense-create" | "import-statements" = "write"): Promise<PilotScope> {
    const pilot = await this.pilot.getPilotChurch();
    const scope = { organizationId: pilot.organizationId, churchId: pilot.churchId };
    // Admin consulta, cadastra despesas pendentes e carrega extratos para conferência.
    const adminAllowed = action !== "write" && hasAccess(actor.grants, { ...scope, roleCodes: [ROLE_CODES.PLATFORM_ADMIN] });
    if (!adminAllowed && !canAccessFinance(actor.grants, scope)) {
      throw new ForbiddenException(
        "Sem permissão de tesouraria nesta congregação",
      );
    }
    return {
      organizationId: pilot.organizationId,
      churchId: pilot.churchId,
    };
  }

  private requireAccountType(type: string): LedgerAccountTypeCode {
    if (!LEDGER_ACCOUNT_TYPES.includes(type as LedgerAccountTypeCode)) {
      throw new BadRequestException("type de conta inválido");
    }
    return type as LedgerAccountTypeCode;
  }

  private requireImportFormat(format: string): BankImportFormatCode {
    if (!BANK_IMPORT_FORMATS.includes(format as BankImportFormatCode)) {
      throw new BadRequestException("format de importação inválido");
    }
    return format as BankImportFormatCode;
  }

  async suggestBankMatches(actor: AuthUser, range?: Pick<StatementRange, "from" | "to">) {
    const bounds = this.statementBounds(range);
    const pilot = await this.requireFinance(actor, "read");
    const lines = await this.prisma.bankStatementLine.findMany({
      where: {
        matchStatus: "UNMATCHED",
        batch: { organizationId: pilot.organizationId, churchId: pilot.churchId, accountId: { not: null } },
        ...(bounds.fromDate || bounds.toDate
          ? { postedAt: { ...(bounds.fromDate ? { gte: bounds.fromDate } : {}), ...(bounds.toDate ? { lte: bounds.toDate } : {}) } }
          : {}),
      },
      include: { batch: { select: { accountId: true } } },
    });
    const entries = await this.prisma.ledgerEntry.findMany({
      where: {
        organizationId: pilot.organizationId,
        churchId: pilot.churchId,
        status: "APPROVED",
        ...(bounds.fromDate || bounds.toDate
          ? { entryDate: { ...(bounds.fromDate ? { gte: bounds.fromDate } : {}), ...(bounds.toDate ? { lte: bounds.toDate } : {}) } }
          : {}),
      },
      include: { lines: true },
    });
    const used = new Set<string>();
    const suggestions = lines.flatMap(line => {
      const postedAt = line.postedAt instanceof Date ? line.postedAt.toISOString().slice(0, 10) : "";
      if (!this.dateInBounds(line.postedAt, bounds)) return [];
      const accountId = line.batch?.accountId;
      if (!accountId) return [];
      const match = entries.find(entry => {
        if (used.has(entry.id) || !this.dateInBounds(entry.entryDate, bounds)) return false;
        if (entry.entryDate.toISOString().slice(0, 10) !== postedAt) return false;
        const bankAmount = entry.lines.reduce((total, part) => {
          if (part.accountId !== accountId) return total;
          return total + (part.side === "DEBIT" ? part.amountCents : -part.amountCents);
        }, 0);
        return bankAmount === line.amountCents;
      });
      if (!match) return [];
      used.add(match.id);
      return [{
        lineId: line.id,
        entryId: match.id,
        amountCents: line.amountCents,
        postedAt,
        description: line.description,
        entryDescription: match.description,
      }];
    });
    return { liveBankApi: false as const, suggestions };
  }

  private async findTextImportDuplicate(
    pilot: PilotScope,
    format: BankImportFormatCode,
    fileHash: string | undefined,
  ) {
    if (!fileHash || typeof this.prisma.bankImportBatch?.findMany !== "function") return null;
    const rows = await this.prisma.bankImportBatch.findMany({
      where: {
        organizationId: pilot.organizationId,
        churchId: pilot.churchId,
        format,
        fileHash,
        accountId: null,
      },
      include: { lines: true },
      take: 5,
    });
    if (!Array.isArray(rows)) return null;
    return rows.find(row => row?.fileHash === fileHash && row?.format === format) ?? null;
  }

  private statementBounds(range?: StatementRange) {
    const from = range?.from?.trim() || undefined;
    const to = range?.to?.trim() || undefined;
    const accountId = range?.accountId?.trim() || undefined;
    const channel = range?.channel?.trim() || undefined;
    if (channel && !["pix", "cartao", "dinheiro", "outras", "movimentacao"].includes(channel)) {
      throw new BadRequestException("O canal deve ser pix, cartao, dinheiro, outras ou movimentacao.");
    }
    const fromDate = from ? this.parseIsoDate(from, "from") : undefined;
    const toDate = to ? this.endOfIsoDate(to, "to") : undefined;
    if (fromDate && toDate && toDate.getTime() < fromDate.getTime()) {
      throw new BadRequestException("A data final precisa ser igual ou posterior à inicial.");
    }
    const parts = [
      from && to ? `Período ${from} a ${to}` : from ? `A partir de ${from}` : to ? `Até ${to}` : "Todos os lançamentos consultados",
    ];
    if (accountId) parts.push("conta filtrada");
    if (channel) parts.push(`canal ${channel}`);
    return {
      fromDate,
      toDate,
      accountId,
      channel,
      label: parts.join(" · "),
      period: { from: from ?? null, to: to ?? null, accountId: accountId ?? null, channel: channel ?? null },
    };
  }

  private entryInBounds(
    row: { entryDate: Date; lines: Array<{ accountId: string; account?: { type: string; code: string } | null }> },
    bounds: ReturnType<FinanceService["statementBounds"]>,
  ) {
    if (!this.dateInBounds(row.entryDate, bounds)) return false;
    if (bounds.accountId && !row.lines.some(line => line.accountId === bounds.accountId)) return false;
    if (bounds.channel && !entryMatchesChannel(row.lines, bounds.channel)) return false;
    return true;
  }

  private dateInBounds(value: Date | null | undefined, bounds: { fromDate?: Date; toDate?: Date }) {
    if (!(value instanceof Date) || Number.isNaN(value.getTime())) return !bounds.fromDate && !bounds.toDate;
    if (bounds.fromDate && value.getTime() < bounds.fromDate.getTime()) return false;
    if (bounds.toDate && value.getTime() > bounds.toDate.getTime()) return false;
    return true;
  }

  private parseIsoDate(raw: string, field: string): Date {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) throw new BadRequestException(`${field} deve ser AAAA-MM-DD`);
    const date = new Date(`${raw}T00:00:00.000Z`);
    if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== raw) {
      throw new BadRequestException(`${field} inválido`);
    }
    return date;
  }

  private endOfIsoDate(raw: string, field: string): Date {
    this.parseIsoDate(raw, field);
    return new Date(`${raw}T23:59:59.999Z`);
  }

  private parseDateOnly(raw: string, field: string): Date {
    const d = new Date(raw);
    if (Number.isNaN(d.getTime())) {
      throw new BadRequestException(`${field} inválido`);
    }
    return d;
  }

  private parseLooseDate(raw: string): Date {
    const d = new Date(raw);
    return Number.isNaN(d.getTime()) ? new Date() : d;
  }

  private async requireAccountInPilot(pilot: PilotScope, accountId: string) {
    const row = await this.prisma.ledgerAccount.findFirst({
      where: {
        id: accountId,
        organizationId: pilot.organizationId,
        churchId: pilot.churchId,
      },
    });
    if (!row) {
      throw new NotFoundException("Conta não encontrada");
    }
    return row;
  }

  private async requireEntryInPilot(pilot: PilotScope, entryId: string) {
    const row = await this.prisma.ledgerEntry.findFirst({
      where: {
        id: entryId,
        organizationId: pilot.organizationId,
        churchId: pilot.churchId,
      },
      include: {
        lines: { include: { account: { select: { type: true, code: true } } } },
        reversedBy: { select: { id: true } },
      },
    });
    if (!row) {
      throw new NotFoundException("Lançamento não encontrado");
    }
    return row;
  }

  private async requireReconciliationInPilot(
    pilot: PilotScope,
    reconciliationId: string,
  ) {
    const row = await this.prisma.reconciliation.findFirst({
      where: {
        id: reconciliationId,
        organizationId: pilot.organizationId,
        churchId: pilot.churchId,
      },
    });
    if (!row) {
      throw new NotFoundException("Conciliação não encontrada");
    }
    return row;
  }

  private async requireBankLineInPilot(pilot: PilotScope, lineId: string) {
    const row = await this.prisma.bankStatementLine.findFirst({
      where: { id: lineId },
      include: {
        batch: {
          select: {
            id: true,
            organizationId: true,
            churchId: true,
            accountId: true,
          },
        },
      },
    });
    if (
      !row ||
      row.batch.organizationId !== pilot.organizationId ||
      row.batch.churchId !== pilot.churchId
    ) {
      throw new NotFoundException("Linha de extrato não encontrada");
    }
    return row;
  }

  private async requireFundInPilot(pilot: PilotScope, fundId: string) {
    const row = await this.prisma.fund.findFirst({
      where: {
        id: fundId,
        organizationId: pilot.organizationId,
        churchId: pilot.churchId,
      },
    });
    if (!row) {
      throw new NotFoundException("Fundo não encontrado");
    }
    return row;
  }

  private async requireCostCenterInPilot(
    pilot: PilotScope,
    costCenterId: string,
  ) {
    const row = await this.prisma.costCenter.findFirst({
      where: {
        id: costCenterId,
        organizationId: pilot.organizationId,
        churchId: pilot.churchId,
      },
    });
    if (!row) {
      throw new NotFoundException("Centro de custo não encontrado");
    }
    return row;
  }

  private async requireBudgetInPilot(pilot: PilotScope, budgetId: string) {
    const row = await this.prisma.budget.findFirst({
      where: {
        id: budgetId,
        organizationId: pilot.organizationId,
        churchId: pilot.churchId,
      },
      include: { lines: true },
    });
    if (!row) {
      throw new NotFoundException("Orçamento não encontrado");
    }
    return row;
  }

  private async requirePeriodInPilot(pilot: PilotScope, periodId: string) {
    const row = await this.prisma.accountingPeriod.findFirst({
      where: {
        id: periodId,
        organizationId: pilot.organizationId,
        churchId: pilot.churchId,
      },
    });
    if (!row) {
      throw new NotFoundException("Período contábil não encontrado");
    }
    return row;
  }

  /** Bloqueia criação se existir período CLOSED para a competência. */
  private async assertPeriodOpen(
    pilot: PilotScope,
    year: number,
    month: number,
    db: Pick<Prisma.TransactionClient, "accountingPeriod"> = this.prisma,
  ) {
    const closed = await db.accountingPeriod.findFirst({
      where: {
        organizationId: pilot.organizationId,
        churchId: pilot.churchId,
        year,
        month,
        status: "CLOSED",
      },
    });
    if (closed) {
      throw new ConflictException({
        code: "ACCOUNTING_PERIOD_CLOSED",
        message: `Competência ${year}-${String(month).padStart(2, "0")} fechada`,
      });
    }
  }

  private toBankLineDto(row: {
    id: string;
    batchId: string;
    postedAt: Date;
    amountCents: number;
    description: string;
    externalRef: string | null;
    matchStatus: string;
    matchedEntryId: string | null;
    createdAt: Date;
  }) {
    return {
      id: row.id,
      batchId: row.batchId,
      postedAt: row.postedAt.toISOString(),
      amountCents: row.amountCents,
      description: row.description,
      externalRef: row.externalRef,
      matchStatus: row.matchStatus,
      matchedEntryId: row.matchedEntryId,
      createdAt: row.createdAt.toISOString(),
    };
  }

  private toAccountDto(row: {
    id: string;
    churchId: string;
    code: string;
    name: string;
    type: string;
    parentId: string | null;
    costCenter: string | null;
    costCenterId?: string | null;
    active: boolean;
    createdAt: Date;
    updatedAt: Date;
  }) {
    return {
      id: row.id,
      churchId: row.churchId,
      code: row.code,
      name: row.name,
      type: row.type,
      parentId: row.parentId,
      costCenter: row.costCenter,
      costCenterId: row.costCenterId ?? null,
      active: row.active,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private toEntryDto(row: {
    id: string;
    churchId: string;
    entryDate: Date;
    description: string;
    status: string;
    amountCents: number;
    createdByUserId: string;
    submittedAt: Date | null;
    firstApprovedByUserId: string | null;
    firstApprovedAt: Date | null;
    secondApprovedByUserId: string | null;
    secondApprovedAt: Date | null;
    rejectedByUserId: string | null;
    rejectedAt: Date | null;
    rejectionReason: string | null;
    reversalOfEntryId: string | null;
    importBatchId: string | null;
    reconciliationId: string | null;
    fundId?: string | null;
    costCenterId?: string | null;
    competenceYear?: number | null;
    competenceMonth?: number | null;
    createdAt: Date;
    updatedAt: Date;
    lines: Array<{
      id: string;
      accountId: string;
      side: string;
      amountCents: number;
      memo: string | null;
      account?: { type: string; code: string } | null;
    }>;
  }) {
    return {
      approvalFlow: this.isExpenseForPastor(row.lines) ? "TREASURER_THEN_PASTOR" : "DUAL_APPROVAL",
      id: row.id,
      churchId: row.churchId,
      entryDate: row.entryDate.toISOString().slice(0, 10),
      description: row.description,
      status: row.status,
      amountCents: row.amountCents,
      createdByUserId: row.createdByUserId,
      submittedAt: row.submittedAt?.toISOString() ?? null,
      firstApprovedByUserId: row.firstApprovedByUserId,
      firstApprovedAt: row.firstApprovedAt?.toISOString() ?? null,
      secondApprovedByUserId: row.secondApprovedByUserId,
      secondApprovedAt: row.secondApprovedAt?.toISOString() ?? null,
      rejectedByUserId: row.rejectedByUserId,
      rejectedAt: row.rejectedAt?.toISOString() ?? null,
      rejectionReason: row.rejectionReason,
      reversalOfEntryId: row.reversalOfEntryId,
      importBatchId: row.importBatchId,
      reconciliationId: row.reconciliationId,
      fundId: row.fundId ?? null,
      costCenterId: row.costCenterId ?? null,
      competenceYear: row.competenceYear ?? null,
      competenceMonth: row.competenceMonth ?? null,
      lines: row.lines.map((l) => ({
        id: l.id,
        accountId: l.accountId,
        side: l.side,
        amountCents: l.amountCents,
        memo: l.memo,
      })),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private toImportDto(row: {
    id: string;
    churchId: string;
    format: string;
    status: string;
    adapter?: string;
    accountId?: string | null;
    filename: string;
    stubNote: string | null;
    lineCount: number;
    createdByUserId: string;
    createdAt: Date;
    updatedAt: Date;
    lines?: Array<{
      id: string;
      postedAt: Date;
      amountCents: number;
      description: string;
      externalRef: string | null;
      matchStatus: string;
      matchedEntryId: string | null;
    }>;
  }) {
    return {
      id: row.id,
      churchId: row.churchId,
      format: row.format,
      status: row.status,
      adapter: row.adapter ?? "FILE",
      accountId: row.accountId ?? null,
      filename: row.filename,
      stubNote: row.stubNote,
      lineCount: row.lineCount,
      createdByUserId: row.createdByUserId,
      liveBankApi: false as const,
      lines: (row.lines ?? []).map((l) => ({
        id: l.id,
        postedAt: l.postedAt.toISOString(),
        amountCents: l.amountCents,
        description: l.description,
        externalRef: l.externalRef,
        matchStatus: l.matchStatus,
        matchedEntryId: l.matchedEntryId,
      })),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private toReconciliationDto(row: {
    id: string;
    churchId: string;
    title: string;
    periodStart: Date;
    periodEnd: Date;
    status: string;
    notes: string | null;
    createdByUserId: string;
    firstApprovedByUserId: string | null;
    firstApprovedAt: Date | null;
    secondApprovedByUserId: string | null;
    secondApprovedAt: Date | null;
    closedAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
  }) {
    return {
      id: row.id,
      churchId: row.churchId,
      title: row.title,
      periodStart: row.periodStart.toISOString().slice(0, 10),
      periodEnd: row.periodEnd.toISOString().slice(0, 10),
      status: row.status,
      notes: row.notes,
      createdByUserId: row.createdByUserId,
      firstApprovedByUserId: row.firstApprovedByUserId,
      firstApprovedAt: row.firstApprovedAt?.toISOString() ?? null,
      secondApprovedByUserId: row.secondApprovedByUserId,
      secondApprovedAt: row.secondApprovedAt?.toISOString() ?? null,
      closedAt: row.closedAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private toFundDto(row: {
    id: string;
    churchId: string;
    code: string;
    name: string;
    active: boolean;
    createdAt: Date;
    updatedAt: Date;
  }) {
    return {
      id: row.id,
      churchId: row.churchId,
      code: row.code,
      name: row.name,
      active: row.active,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private toCostCenterDto(row: {
    id: string;
    churchId: string;
    code: string;
    name: string;
    active: boolean;
    createdAt: Date;
    updatedAt: Date;
  }) {
    return {
      id: row.id,
      churchId: row.churchId,
      code: row.code,
      name: row.name,
      active: row.active,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private toBudgetDto(row: {
    id: string;
    churchId: string;
    year: number;
    title: string;
    status: string;
    notes: string | null;
    createdByUserId: string;
    createdAt: Date;
    updatedAt: Date;
    lines: Array<{
      id: string;
      accountId: string;
      fundId: string | null;
      costCenterId: string | null;
      plannedCents: number;
      notes: string | null;
    }>;
  }) {
    return {
      id: row.id,
      churchId: row.churchId,
      year: row.year,
      title: row.title,
      status: row.status,
      notes: row.notes,
      createdByUserId: row.createdByUserId,
      lines: row.lines.map((l) => ({
        id: l.id,
        accountId: l.accountId,
        fundId: l.fundId,
        costCenterId: l.costCenterId,
        plannedCents: l.plannedCents,
        notes: l.notes,
      })),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private toPeriodDto(row: {
    id: string;
    churchId: string;
    year: number;
    month: number;
    status: string;
    closedAt: Date | null;
    closedByUserId: string | null;
    notes: string | null;
    createdAt: Date;
    updatedAt: Date;
  }) {
    return {
      id: row.id,
      churchId: row.churchId,
      year: row.year,
      month: row.month,
      status: row.status,
      closedAt: row.closedAt?.toISOString() ?? null,
      closedByUserId: row.closedByUserId,
      notes: row.notes,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private toAttachmentMeta(row: {
    id: string;
    entryId: string;
    displayName: string;
    contentType: string;
    byteSize: number;
    createdAt: Date;
    uploadedByUserId: string;
  }) {
    return {
      id: row.id,
      entryId: row.entryId,
      displayName: row.displayName,
      contentType: row.contentType,
      byteSize: row.byteSize,
      uploadedByUserId: row.uploadedByUserId,
      createdAt: row.createdAt.toISOString(),
      // storageKey nunca exposto ao FE
    };
  }
}

function sanitizeDisplayName(name: string): string {
  const base = name.split(/[/\\]/).pop()?.trim() || "anexo";
  return base.replace(/[^\w.\- ()[\]]+/g, "_").slice(0, 180) || "anexo";
}
