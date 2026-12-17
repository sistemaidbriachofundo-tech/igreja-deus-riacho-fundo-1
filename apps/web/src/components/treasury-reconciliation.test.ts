import { describe, expect, it } from "vitest";
import { reconciliationStatusLabel } from "./TreasuryReconciliation";

describe("conciliação da tesouraria", () => {
  it("nomeia cada etapa sem tratar aprovação como fechamento", () => {
    expect(reconciliationStatusLabel("OPEN")).toBe("Aberta");
    expect(reconciliationStatusLabel("PENDING_APPROVAL")).toBe("Aguardando dupla aprovação");
    expect(reconciliationStatusLabel("APPROVED")).toBe("Aprovada");
    expect(reconciliationStatusLabel("CLOSED")).toBe("Fechada");
    expect(reconciliationStatusLabel("LIVE")).toBe("Estado não informado");
  });
});
