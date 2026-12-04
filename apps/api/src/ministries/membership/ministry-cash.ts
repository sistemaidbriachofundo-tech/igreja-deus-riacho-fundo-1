/**
 * Caixa do ministério a partir de lançamentos aprovados.
 * O centro vale quando o código é `MIN:{id}` ou o slug do ministério.
 * Sem esse vínculo o saldo fica nulo: não vira zero e não herda outro caixa.
 * Entram só lançamentos APPROVED. O original REVERSED fica de fora;
 * o estorno aprovado entra com o sinal das próprias linhas.
 * Transferência é movimento de caixa sem receita nem despesa.
 * A competência, quando informada, define o mês do extrato; senão vale a data do lançamento.
 * A taxa 5.9 entra porque reduz o caixa. O relatório de custo ministerial continua sem ela.
 */

export type MinistryCashLine = {
  side: "DEBIT" | "CREDIT";
  amountCents: number;
  accountType: string;
  accountCode: string;
};

export type MinistryCashEntryInput = {
  id: string;
  status: string;
  entryDate: Date;
  description: string;
  competenceYear: number | null;
  competenceMonth: number | null;
  reversalOfEntryId: string | null;
  costCenterId: string | null;
  lines: MinistryCashLine[];
};

export type MinistryCashCenter = { id: string; code: string };

export type MinistryCashKind = "entrada" | "despesa" | "transferencia" | "estorno";

export type MinistryCashPublicEntry = {
  id: string;
  entryDate: string;
  competence: string | null;
  kind: MinistryCashKind;
  amountCents: number;
  description: string;
};

export type MinistryCashStatement = {
  configured: boolean;
  balanceCents: number | null;
  incomeCents: number | null;
  expenseCents: number | null;
  /** Movimento de qualquer conta ASSET no centro. Não substitui o saldo 1.1. */
  assetMovementCents: number | null;
  entryCount: number | null;
  entries: MinistryCashPublicEntry[];
  scope: {
    costCenterCodes: string[];
    cashAccountPrefix: "1.1";
    demonstrationCashAccountCodes?: string[];
    status: "APPROVED";
    from: string | null;
    to: string | null;
  };
};

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export function cashPeriodError(from?: string, to?: string): string | null {
  if ((from && !DAY.test(from)) || (to && !DAY.test(to))) return "Informe o período como AAAA-MM-DD.";
  if (from && to && from > to) return "O início do período é posterior ao fim.";
  return null;
}

export function linkedMinistryCenters(
  ministry: { id: string; slug: string },
  centers: readonly MinistryCashCenter[],
): MinistryCashCenter[] {
  const slug = ministry.slug.trim().toLowerCase();
  const code = `MIN:${ministry.id}`;
  return centers.filter((center) => center.code === code || center.code.trim().toLowerCase() === slug);
}

export function ministryCashStatement(input: {
  ministry: { id: string; slug: string };
  centers: readonly MinistryCashCenter[];
  entries: readonly MinistryCashEntryInput[];
  from?: string;
  to?: string;
  allowDemonstrationCash?: boolean;
}): MinistryCashStatement {
  const linked = linkedMinistryCenters(input.ministry, input.centers);
  const scope = {
    costCenterCodes: linked.map((center) => center.code),
    cashAccountPrefix: "1.1" as const,
    ...(input.allowDemonstrationCash ? { demonstrationCashAccountCodes: ["QA-CAIXA", "QA.1.1"] } : {}),
    status: "APPROVED" as const,
    from: input.from ?? null,
    to: input.to ?? null,
  };
  const empty: MinistryCashStatement = {
    configured: false,
    balanceCents: null,
    incomeCents: null,
    expenseCents: null,
    assetMovementCents: null,
    entryCount: null,
    entries: [],
    scope: { ...scope, costCenterCodes: [] },
  };
  if (linked.length === 0) return empty;
  const ids = new Set(linked.map((center) => center.id));
  let balanceCents = 0;
  let incomeCents = 0;
  let expenseCents = 0;
  let assetMovementCents = 0;
  const entries: MinistryCashPublicEntry[] = [];
  for (const entry of input.entries) {
    if (entry.status !== "APPROVED") continue;
    if (!entry.costCenterId || !ids.has(entry.costCenterId)) continue;
    const window = competenceWindow(entry);
    if (input.from && window.end < input.from) continue;
    if (input.to && window.start > input.to) continue;
    const totals = lineTotals(entry.lines, input.allowDemonstrationCash === true);
    balanceCents += totals.cash;
    incomeCents += totals.income;
    expenseCents += totals.expense;
    assetMovementCents += totals.asset;
    entries.push(publicEntry(entry, window, totals));
  }
  return {
    configured: true,
    balanceCents,
    incomeCents,
    expenseCents,
    assetMovementCents,
    entryCount: entries.length,
    entries,
    scope,
  };
}

/** Only canonical 1.1 accounts, plus explicitly named test accounts in QA. */
export function isMinistryCashAccount(value: string, allowDemonstrationCash = false): boolean {
  const code = value.trim().toUpperCase();
  if (/^1\.1(?:\.\d+)*$/.test(code)) return true;
  return allowDemonstrationCash && (code === "QA-CAIXA" || /^QA\.1\.1(?:\.\d+)*$/.test(code));
}

function lineTotals(lines: readonly MinistryCashLine[], allowDemonstrationCash: boolean) {
  let cash = 0;
  let asset = 0;
  let income = 0;
  let expense = 0;
  for (const line of lines) {
    if (!Number.isInteger(line.amountCents)) throw new Error("MINISTRY_CASH_LINE_INVALID");
    const signed = line.side === "DEBIT" ? line.amountCents : -line.amountCents;
    const type = line.accountType.trim().toUpperCase();
    if (type === "ASSET") {
      asset += signed;
      if (isMinistryCashAccount(line.accountCode, allowDemonstrationCash)) cash += signed;
    }
    if (type === "REVENUE") income += -signed;
    if (type === "EXPENSE") expense += signed;
  }
  return { cash, asset, income, expense };
}

function publicEntry(
  entry: MinistryCashEntryInput,
  window: { start: string; competence: string | null },
  totals: { cash: number; income: number; expense: number },
): MinistryCashPublicEntry {
  const reversal = Boolean(entry.reversalOfEntryId);
  const transfer = totals.income === 0 && totals.expense === 0;
  const kind: MinistryCashKind = reversal
    ? "estorno"
    : transfer
      ? "transferencia"
      : totals.expense > totals.income
        ? "despesa"
        : "entrada";
  const amountCents = kind === "despesa"
    ? totals.expense - totals.income
    : kind === "entrada"
      ? totals.income - totals.expense
      : totals.cash;
  return {
    id: entry.id,
    entryDate: window.start,
    competence: window.competence,
    kind,
    amountCents,
    description: publicDescription(entry.description),
  };
}

function competenceWindow(entry: MinistryCashEntryInput): { start: string; end: string; competence: string | null } {
  const year = entry.competenceYear;
  const month = entry.competenceMonth;
  if (year && month && month >= 1 && month <= 12) {
    const label = `${year}-${String(month).padStart(2, "0")}`;
    const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
    return { start: `${label}-01`, end: `${label}-${String(last).padStart(2, "0")}`, competence: label };
  }
  const day = entry.entryDate.toISOString().slice(0, 10);
  return { start: day, end: day, competence: null };
}

function publicDescription(value: string): string {
  const cleaned = value
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 160);
  return cleaned || "Lançamento aprovado";
}
