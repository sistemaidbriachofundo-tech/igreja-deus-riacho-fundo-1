export interface BalanceLine {
  side: string;
  amountCents: number;
  accountId: string;
  account: { id: string; code: string; name: string; type: string };
  entry: { costCenterId: string | null; entryDate?: Date };
}

export const TREASURY_CHANNEL_CODES = {
  pix: ["4.2.10.01"],
  cartao: ["4.2.10.02", "1.2.20.01"],
  dinheiro: ["4.2.10.03", "1.2.20.02"],
} as const;

const CHANNEL_CODE_SET = new Set<string>(Object.values(TREASURY_CHANNEL_CODES).flat());

export interface ChannelBalance {
  id: "cartao" | "dinheiro" | "bancos";
  name: string;
  balanceCents: number;
}

export interface BankBalance {
  accountId: string;
  code: string;
  name: string;
  balanceCents: number;
  centers: Array<{ costCenterId: string | null; balanceCents: number }>;
}

function signedCash(side: string, amountCents: number) {
  return side === "DEBIT" ? amountCents : -amountCents;
}

function isCash(account: { type: string; code: string }) {
  return account.type === "ASSET" && /^1\.1(\.|$)/.test(account.code);
}

function isPayable(account: { type: string; code: string }) {
  return account.type === "LIABILITY" && /^2\.1(\.|$)/.test(account.code);
}

/** Saldos de caixa/banco aprovados, separados por centro de custo. Estornos entram invertidos e se anulam. */
/** Canal do lançamento a partir das contas do razão. Não consulta banco. */
export function entryMatchesChannel(
  lines: ReadonlyArray<{ account?: { type: string; code: string } | null }>,
  channel: string,
): boolean {
  const present = lines.flatMap(line => line.account ? [line.account] : []);
  if (channel === "pix" || channel === "cartao" || channel === "dinheiro") {
    const codes: readonly string[] = TREASURY_CHANNEL_CODES[channel];
    return present.some(account => codes.includes(account.code));
  }
  if (channel === "outras") {
    return present.some(account => account.type === "REVENUE" && !CHANNEL_CODE_SET.has(account.code));
  }
  if (channel === "movimentacao") {
    const revenue = present.some(account => account.type === "REVENUE");
    const known = present.some(account => CHANNEL_CODE_SET.has(account.code));
    return !revenue && !known;
  }
  return false;
}

export function projectBankBalances(lines: readonly BalanceLine[]) {
  const banks = new Map<string, BankBalance>();
  const centers = new Map<string, Map<string, number>>();
  const pending = { cartao: 0, dinheiro: 0 };
  let openPayablesCents = 0;
  for (const line of lines) {
    if (isCash(line.account)) {
      const amount = signedCash(line.side, line.amountCents);
      const bank = banks.get(line.accountId) ?? {
        accountId: line.accountId,
        code: line.account.code,
        name: line.account.name,
        balanceCents: 0,
        centers: [],
      };
      bank.balanceCents += amount;
      banks.set(line.accountId, bank);
      const key = line.entry.costCenterId ?? "";
      const byCenter = centers.get(line.accountId) ?? new Map<string, number>();
      byCenter.set(key, (byCenter.get(key) ?? 0) + amount);
      centers.set(line.accountId, byCenter);
    }
    if (line.account.type === "ASSET" && line.account.code === "1.2.20.01") {
      pending.cartao += signedCash(line.side, line.amountCents);
    }
    if (line.account.type === "ASSET" && line.account.code === "1.2.20.02") {
      pending.dinheiro += signedCash(line.side, line.amountCents);
    }
    if (isPayable(line.account)) {
      openPayablesCents += line.side === "CREDIT" ? line.amountCents : -line.amountCents;
    }
  }
  const bankRows = [...banks.values()].map(bank => ({
      ...bank,
      centers: [...(centers.get(bank.accountId) ?? [])].map(([key, balanceCents]) => ({
        costCenterId: key || null,
        balanceCents,
      })),
    }));
  const channels: ChannelBalance[] = [
    { id: "cartao", name: "Cartão a receber", balanceCents: pending.cartao },
    { id: "dinheiro", name: "Dinheiro a depositar", balanceCents: pending.dinheiro },
    { id: "bancos", name: "Caixa e bancos", balanceCents: bankRows.reduce((sum, bank) => sum + bank.balanceCents, 0) },
  ];
  return {
    liveBankApis: false as const,
    banks: bankRows,
    channels,
    openPayablesCents,
  };
}
