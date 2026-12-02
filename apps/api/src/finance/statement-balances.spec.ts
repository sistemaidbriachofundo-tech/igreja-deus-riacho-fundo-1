import { entryMatchesChannel, projectBankBalances } from "./statement-balances";

describe("saldos por banco e centro de custo", () => {
  it("separa caixa por centro e mantém o a pagar em aberto", () => {
    const result = projectBankBalances([
      line("DEBIT", 10000, "bank", "1.1.10.01", "ASSET", "Banco", "culto"),
      line("CREDIT", 4000, "bank", "1.1.10.01", "ASSET", "Banco", "culto"),
      line("DEBIT", 2500, "bank", "1.1.10.01", "ASSET", "Banco", "social"),
      line("CREDIT", 1500, "cash", "1.1.01", "ASSET", "Caixa", null),
      line("CREDIT", 5000, "ap", "2.1.01", "LIABILITY", "Fornecedores", "culto"),
      line("DEBIT", 2000, "ap", "2.1.01", "LIABILITY", "Fornecedores", "culto"),
    ]);
    expect(result.liveBankApis).toBe(false);
    expect(result.channels).toEqual([
      { id: "cartao", name: "Cartão a receber", balanceCents: 0 },
      { id: "dinheiro", name: "Dinheiro a depositar", balanceCents: 0 },
      { id: "bancos", name: "Caixa e bancos", balanceCents: 7000 },
    ]);
    expect(result.openPayablesCents).toBe(3000);
    expect(result.banks).toEqual([
      {
        accountId: "bank", code: "1.1.10.01", name: "Banco", balanceCents: 8500,
        centers: [
          { costCenterId: "culto", balanceCents: 6000 },
          { costCenterId: "social", balanceCents: 2500 },
        ],
      },
      {
        accountId: "cash", code: "1.1.01", name: "Caixa", balanceCents: -1500,
        centers: [{ costCenterId: null, balanceCents: -1500 }],
      },
    ]);
  });

  it("separa cartão a receber do saldo de banco", () => {
    const result = projectBankBalances([
      line("DEBIT", 8000, "bank", "1.1.10.01", "ASSET", "Banco", null),
      line("DEBIT", 2500, "card", "1.2.20.01", "ASSET", "Cartão", null),
      line("CREDIT", 500, "card", "1.2.20.01", "ASSET", "Cartão", null),
    ]);
    expect(result.channels).toEqual([
      { id: "cartao", name: "Cartão a receber", balanceCents: 2000 },
      { id: "dinheiro", name: "Dinheiro a depositar", balanceCents: 0 },
      { id: "bancos", name: "Caixa e bancos", balanceCents: 8000 },
    ]);
  });

  it("reconhece pix e deixa despesa fora desse canal", () => {
    expect(entryMatchesChannel([{ account: { type: "REVENUE", code: "4.2.10.01" } }], "pix")).toBe(true);
    expect(entryMatchesChannel([{ account: { type: "EXPENSE", code: "5.1.01" } }], "pix")).toBe(false);
    expect(entryMatchesChannel([{ account: { type: "EXPENSE", code: "5.1.01" } }], "movimentacao")).toBe(true);
    expect(entryMatchesChannel([{ account: { type: "REVENUE", code: "4.9.01" } }], "outras")).toBe(true);
  });
});

function line(side: string, amountCents: number, accountId: string, code: string, type: string, name: string, costCenterId: string | null) {
  return {
    side, amountCents, accountId,
    account: { id: accountId, code, name, type },
    entry: { costCenterId },
  };
}
