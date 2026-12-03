import { describe, expect, it, vi } from "vitest";
import { apiPost } from "./api";
import {
  MONTHLY_ROSTER_TIMEOUT_MS, monthlyDecisions, monthlySlotChoice, monthlyVacancyMessage, nextRosterMonth, persistRosterDraft, rosterEditable,
  type MonthlyPreview,
} from "./monthly-roster-simulation";

vi.mock("./api", () => ({
  apiPost: vi.fn(),
  apiGet: vi.fn(),
  ApiRequestError: class ApiRequestError extends Error {
    status: number;
    constructor(status = 0) {
      super("api");
      this.status = status;
    }
  },
}));

const preview: MonthlyPreview = {
  month: "2026-12", revision: "rev-1", responses: 4, members: 5,
  rosters: [
    { id: "draft", title: "Rascunho", serviceAt: "2026-12-06T13:00:00Z", status: "DRAFT", positions: [
      { slotId: "fixed", roleLabel: "Recepção", personId: "a", personName: "Ana", locked: true },
      { slotId: "pair", roleLabel: "Ofertas", requiresCouple: true },
      { slotId: "removed", roleLabel: "Apoio", personId: "b", personName: "Bruno" },
      { slotId: "protected", roleLabel: "Apoio", readOnly: true, personId: "c", personName: "Carla" },
    ] },
    { id: "published", title: "Publicada", serviceAt: "2026-12-10T23:00:00Z", status: "PUBLISHED", positions: [
      { slotId: "published-slot", roleLabel: "Recepção", personId: "a", personName: "Ana" },
    ] },
  ],
};

describe("simulação mensal de escalas", () => {
  it("preserva escolhas fixadas, representa a vaga liberada e deixa cultos publicados fora da gravação", () => {
    const decisions = monthlyDecisions(preview, {
      pair: { choice: { personId: "d", personName: "Davi", partnerPersonId: "e", partnerName: "Eva" }, locked: true },
      removed: { choice: null, locked: true },
      "published-slot": { choice: null, locked: false },
    });
    expect(decisions).toEqual([
      { slotId: "fixed", personId: "a", locked: true },
      { slotId: "pair", personId: "d", partnerPersonId: "e", locked: true },
      { slotId: "removed", personId: null, locked: false },
    ]);
  });

  it("lembra as escolhas fixadas retornadas pelo backend após recalcular", () => {
    expect(monthlySlotChoice(preview.rosters[0].positions[0], {})).toMatchObject({ choice: { personId: "a" }, locked: true });
  });

  it("permite editar um culto novo na simulação e protege cultos já publicados ou cancelados", () => {
    const roster = preview.rosters[0];
    expect(rosterEditable({ ...roster, status: "MISSING" })).toBe(true);
    expect(rosterEditable({ ...roster, status: "PUBLISHED" })).toBe(false);
    expect(rosterEditable({ ...roster, status: "CANCELLED" })).toBe(false);
  });

  it("distingue pesquisa sem resposta de indisponibilidade declarada", () => {
    expect(monthlyVacancyMessage({ slotId: "x", roleLabel: "Apoio", reasons: ["MONTHLY_UNANSWERED"] })).toMatch(/ainda não informada/);
    expect(monthlyVacancyMessage({ slotId: "x", roleLabel: "Apoio", reasons: ["MONTHLY_NOT_AVAILABLE"] })).toMatch(/Indisponibilidade informada/);
  });

  it("não cancela o sorteio depois de oito segundos quando a API retorna mais tarde", () => {
    expect(MONTHLY_ROSTER_TIMEOUT_MS).toBeGreaterThan(8_475);
    expect(MONTHLY_ROSTER_TIMEOUT_MS).toBe(60_000);
  });

  it("sugere o próximo mês pela data de Brasília", () => {
    expect(nextRosterMonth(new Date("2027-01-01T00:05:00Z"))).toBe("2027-01");
  });
});

describe("gravação do rascunho mensal", () => {
  it("só grava depois da simulação com revisão e devolve a contagem da API", async () => {
    vi.mocked(apiPost).mockReset();
    vi.mocked(apiPost)
      .mockResolvedValueOnce({ month: "2026-12", revision: "rev-9", rosters: preview.rosters })
      .mockResolvedValueOnce({ savedRosters: 2 });
    await expect(persistRosterDraft("min", "tok", { month: "2026-12", moduleId: "eq" })).resolves.toEqual({ savedRosters: 2 });
    expect(apiPost).toHaveBeenNthCalledWith(1, "/rosters/by-ministry/min/monthly-simulation", "tok",
      { month: "2026-12", moduleId: "eq" }, { timeoutMs: 60_000 });
    expect(apiPost).toHaveBeenNthCalledWith(2, "/rosters/by-ministry/min/monthly-simulation/save", "tok",
      expect.objectContaining({ month: "2026-12", moduleId: "eq", revision: "rev-9" }), { timeoutMs: 60_000 });
  });

  it("não chama a gravação quando a simulação não traz revisão", async () => {
    vi.mocked(apiPost).mockReset();
    vi.mocked(apiPost).mockResolvedValueOnce({ month: "2026-12", rosters: [] });
    await expect(persistRosterDraft("min", "tok", { month: "2026-12" })).rejects.toThrow(/sem revisão/);
    expect(apiPost).toHaveBeenCalledTimes(1);
  });

  it("não inventa sucesso quando a gravação falha", async () => {
    vi.mocked(apiPost).mockReset();
    vi.mocked(apiPost)
      .mockResolvedValueOnce({ month: "2026-12", revision: "rev-9", rosters: [] })
      .mockRejectedValueOnce(new Error("recusado"));
    await expect(persistRosterDraft("min", "tok", { month: "2026-12" })).rejects.toThrow("recusado");
  });
});
