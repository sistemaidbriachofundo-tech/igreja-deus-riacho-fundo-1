import { BadRequestException } from "@nestjs/common";
import { StreamableFile } from "@nestjs/common";
import { FinanceController } from "./finance.controller";
import type { AuthUser } from "../auth/types/auth-user";

describe("FinanceController", () => {
  const user = { userId: "u-tes", personId: "p-tesoureiro", email: "tesouraria@example.test", grants: [] } as AuthUser;

  function controller() {
    const finance = {
      balances: jest.fn(async () => "saldos"),
      exportStatement: jest.fn(async () => ({
        contentType: "application/pdf", filename: "extrato.pdf", bytes: Buffer.from("pdf"),
      })),
      markPayablePaid: jest.fn(async () => "pago"),
      listEntries: jest.fn(async () => "extrato"),
      uploadBankStatement: jest.fn(async () => "arquivo"),
      suggestBankMatches: jest.fn(async () => "sugestoes"),
    };
    return { finance, controller: new FinanceController(finance as never) };
  }

  it("sonda o adaptador mock sem contactar banco", () => {
    const { controller: api } = controller();
    expect(api.mockProbe("brb")).toMatchObject({ adapter: "BRB", live: false });
    expect(() => api.mockProbe("desconhecido")).toThrow(BadRequestException);
    expect(() => api.mockProbe("FILE")).toThrow(/Nenhum banco foi contactado/);
  });

  it("exporta extrato, recusa formato e encaminha saldos, baixa e recorte", async () => {
    const { finance, controller: api } = controller();
    const res = { setHeader: jest.fn() };
    await expect(api.exportStatement(user, "csv", undefined, undefined, undefined, undefined, res as never)).rejects.toBeInstanceOf(BadRequestException);
    const file = await api.exportStatement(user, "pdf", "2026-12-01", "2026-12-09", "conta", "pix", res as never);
    expect(file).toBeInstanceOf(StreamableFile);
    expect(res.setHeader).toHaveBeenCalledWith("Content-Type", "application/pdf");
    expect(finance.exportStatement).toHaveBeenCalledWith(user, "pdf", {
      from: "2026-12-01", to: "2026-12-09", accountId: "conta", channel: "pix",
    });
    expect(await api.balances(user, "2026-12-09")).toBe("saldos");
    expect(await api.balances(user)).toBe("saldos");
    expect(await api.markPayablePaid(user, "entry-1", { method: "PIX" } as never)).toBe("pago");
    expect(() => api.listEntries(user, undefined, "outro")).toThrow(BadRequestException);
    expect(await api.listEntries(user, "APPROVED", "payables", "2026-12-01", "2026-12-09", "conta", "pix")).toBe("extrato");
    expect(finance.listEntries).toHaveBeenCalledWith(user, "APPROVED", "payables", {
      from: "2026-12-01", to: "2026-12-09", accountId: "conta", channel: "pix",
    });
    const upload = { originalname: "mp.csv", buffer: Buffer.from("csv") };
    expect(await api.uploadMercadoPagoReleases(user, "conta", upload)).toBe("arquivo");
    expect(finance.uploadBankStatement).toHaveBeenCalledWith(user, "conta", upload, "CSV");
    expect(await api.suggestBankMatches(user, "2026-12-01", "2026-12-09")).toBe("sugestoes");
  });
});
