import { cashPeriodError, isMinistryCashAccount, ministryCashStatement, type MinistryCashEntryInput } from "./ministry-cash";

const ministry = { id: "min-homens", slug: "homens" };
const centers = [
  { id: "cc-homens", code: "MIN:min-homens" },
  { id: "cc-mulheres", code: "MIN:min-mulheres" },
];

function entry(partial: Partial<MinistryCashEntryInput> & Pick<MinistryCashEntryInput, "id" | "lines">): MinistryCashEntryInput {
  return {
    status: "APPROVED",
    entryDate: new Date("2026-11-02T00:00:00.000Z"),
    description: "Movimento sintético",
    competenceYear: null,
    competenceMonth: null,
    reversalOfEntryId: null,
    costCenterId: "cc-homens",
    ...partial,
  };
}

describe("caixa do ministério", () => {
  it("falha fechado sem centro e ignora rascunho, estorno original e outro ministério", () => {
    expect(ministryCashStatement({ ministry, centers: [], entries: [] })).toMatchObject({
      configured: false, balanceCents: null, incomeCents: null, expenseCents: null, entries: [],
    });
    const statement = ministryCashStatement({
      ministry,
      centers,
      entries: [
        entry({
          id: "oferta",
          lines: [
            { side: "DEBIT", amountCents: 8000, accountType: "ASSET", accountCode: "1.1.01" },
            { side: "CREDIT", amountCents: 8000, accountType: "REVENUE", accountCode: "4.1" },
          ],
        }),
        entry({
          id: "despesa",
          lines: [
            { side: "DEBIT", amountCents: 2000, accountType: "EXPENSE", accountCode: "5.1" },
            { side: "CREDIT", amountCents: 2000, accountType: "ASSET", accountCode: "1.1.01" },
          ],
        }),
        entry({
          id: "rascunho",
          status: "DRAFT",
          lines: [
            { side: "DEBIT", amountCents: 90000, accountType: "ASSET", accountCode: "1.1.01" },
            { side: "CREDIT", amountCents: 90000, accountType: "REVENUE", accountCode: "4.1" },
          ],
        }),
        entry({
          id: "revertido",
          status: "REVERSED",
          lines: [
            { side: "DEBIT", amountCents: 1000, accountType: "ASSET", accountCode: "1.1.01" },
            { side: "CREDIT", amountCents: 1000, accountType: "REVENUE", accountCode: "4.1" },
          ],
        }),
        entry({
          id: "outro",
          costCenterId: "cc-mulheres",
          lines: [
            { side: "DEBIT", amountCents: 5000, accountType: "ASSET", accountCode: "1.1.01" },
            { side: "CREDIT", amountCents: 5000, accountType: "REVENUE", accountCode: "4.1" },
          ],
        }),
      ],
    });
    expect(statement).toMatchObject({ configured: true, balanceCents: 6000, incomeCents: 8000, expenseCents: 2000, entryCount: 2 });
    expect(statement.entries.map((item) => item.id)).toEqual(["oferta", "despesa"]);
    expect(statement.entries.map((item) => item.kind)).toEqual(["entrada", "despesa"]);
  });

  it("aplica estorno aprovado, transferência e competência", () => {
    const statement = ministryCashStatement({
      ministry,
      centers,
      from: "2026-11-01",
      to: "2026-11-30",
      entries: [
        entry({
          id: "oferta",
          competenceYear: 2026,
          competenceMonth: 10,
          lines: [
            { side: "DEBIT", amountCents: 4000, accountType: "ASSET", accountCode: "1.1.01" },
            { side: "CREDIT", amountCents: 4000, accountType: "REVENUE", accountCode: "4.1" },
          ],
        }),
        entry({
          id: "estorno",
          reversalOfEntryId: "oferta-original",
          lines: [
            { side: "CREDIT", amountCents: 1000, accountType: "ASSET", accountCode: "1.1.01" },
            { side: "DEBIT", amountCents: 1000, accountType: "REVENUE", accountCode: "4.1" },
          ],
        }),
        entry({
          id: "transferencia",
          lines: [
            { side: "CREDIT", amountCents: 500, accountType: "ASSET", accountCode: "1.1.01" },
            { side: "DEBIT", amountCents: 500, accountType: "ASSET", accountCode: "1.2.01" },
          ],
        }),
      ],
    });
    expect(statement.entries.map((item) => item.id)).toEqual(["estorno", "transferencia"]);
    expect(statement.entries.map((item) => item.kind)).toEqual(["estorno", "transferencia"]);
    expect(statement).toMatchObject({ balanceCents: -1500, incomeCents: -1000, expenseCents: 0 });
    expect(statement.scope).toMatchObject({ cashAccountPrefix: "1.1", from: "2026-11-01", to: "2026-11-30", status: "APPROVED" });
    expect(cashPeriodError("2026-12-01", "2026-11-01")).toMatch(/posterior/);
    expect(statement.assetMovementCents).toBe(-1000);
  });

  it("a Atmosfera com ativo fora de 1.1 fica com saldo zero e movimento de 3558", () => {
    const lines = (side: "DEBIT" | "CREDIT", amountCents: number, accountType: string, accountCode: string) =>
      ({ side, amountCents, accountType, accountCode });
    const atmosfera = { id: "atmosfera", slug: "atmosfera" };
    const statement = ministryCashStatement({
      ministry: atmosfera,
      centers: [{ id: "cc-atm", code: "MIN:atmosfera" }],
      entries: [
        entry({
          id: "receitas",
          costCenterId: "cc-atm",
          lines: [
            lines("DEBIT", 562800, "ASSET", "1.3.01"),
            lines("CREDIT", 562800, "REVENUE", "4.1"),
          ],
        }),
        entry({
          id: "despesas",
          costCenterId: "cc-atm",
          lines: [
            lines("DEBIT", 207000, "EXPENSE", "5.1"),
            lines("CREDIT", 207000, "ASSET", "1.3.01"),
          ],
        }),
      ],
    });
    expect(statement.balanceCents).toBe(0);
    expect(statement.incomeCents).toBe(562800);
    expect(statement.expenseCents).toBe(207000);
    expect(statement.assetMovementCents).toBe(355800);
    expect(statement.balanceCents).not.toBe(statement.assetMovementCents);
    const cash = ministryCashStatement({
      ministry: atmosfera,
      centers: [{ id: "cc-atm", code: "MIN:atmosfera" }],
      entries: [
        entry({
          id: "receitas-caixa",
          costCenterId: "cc-atm",
          lines: [
            lines("DEBIT", 562800, "ASSET", "1.1.01"),
            lines("CREDIT", 562800, "REVENUE", "4.1"),
          ],
        }),
        entry({
          id: "despesas-caixa",
          costCenterId: "cc-atm",
          lines: [
            lines("DEBIT", 207000, "EXPENSE", "5.1"),
            lines("CREDIT", 207000, "ASSET", "1.1.01"),
          ],
        }),
      ],
    });
    expect(cash.balanceCents).toBe(355800);
    expect(cash.scope.costCenterCodes).toEqual(["MIN:atmosfera"]);
  });

  it("rejeita linha inválida", () => {
    expect(() => ministryCashStatement({
      ministry,
      centers,
      entries: [entry({ id: "ruim", lines: [{ side: "DEBIT", amountCents: 1.5, accountType: "EXPENSE", accountCode: "5.1" }] })],
    })).toThrow("MINISTRY_CASH_LINE_INVALID");
  });

  it("conta o caixa 1.1 com prefixo de QA e deixa o ativo 1.2 fora do saldo", () => {
    const debits = Array.from({ length: 6 }, (_, index) => entry({
      id: `entrada-${index}`,
      lines: [
        { side: "DEBIT", amountCents: 93800, accountType: "ASSET", accountCode: "QA-CAIXA" },
        { side: "CREDIT", amountCents: 93800, accountType: "REVENUE", accountCode: "QA.4.1.01" },
      ],
    }));
    const credits = Array.from({ length: 6 }, (_, index) => entry({
      id: `saida-${index}`,
      lines: [
        { side: "DEBIT", amountCents: 34500, accountType: "EXPENSE", accountCode: "QA.5.1.01" },
        { side: "CREDIT", amountCents: 34500, accountType: "ASSET", accountCode: "QA.1.1.01" },
      ],
    }));
    const otherAsset = entry({
      id: "outro-ativo",
      lines: [
        { side: "DEBIT", amountCents: 900, accountType: "ASSET", accountCode: "1.2.01" },
        { side: "CREDIT", amountCents: 900, accountType: "LIABILITY", accountCode: "2.1.01" },
      ],
    });
    const statement = ministryCashStatement({ ministry, centers, entries: [...debits, ...credits, otherAsset], allowDemonstrationCash: true });
    expect(statement).toMatchObject({
      configured: true,
      balanceCents: 355800,
      incomeCents: 562800,
      expenseCents: 207000,
      assetMovementCents: 356700,
      scope: {
        cashAccountPrefix: "1.1",
        status: "APPROVED",
        from: null,
        to: null,
        costCenterCodes: ["MIN:min-homens"],
      },
    });
    expect(statement.balanceCents).toBe(355800);
    expect(statement.balanceCents).not.toBe(statement.assetMovementCents);
    expect(ministryCashStatement({ ministry, centers, entries: [...debits, ...credits] }).balanceCents).toBe(0);
  });

  it("only accepts the canonical cash hierarchy and explicitly scoped QA accounts", () => {
    for (const code of ["1.1", "1.1.01", "1.1.10.933"]) {
      expect(isMinistryCashAccount(code)).toBe(true);
    }
    for (const code of ["QA-CAIXA", "QA.1.1.01"]) {
      expect(isMinistryCashAccount(code)).toBe(false);
      expect(isMinistryCashAccount(code, true)).toBe(true);
    }
    for (const code of ["1.2.1.1", "2.1.1", "FAKE.1.1", "QA.2.1.1", "1.10", "1.1.invalid"]) {
      expect(isMinistryCashAccount(code, true)).toBe(false);
    }
  });
});
