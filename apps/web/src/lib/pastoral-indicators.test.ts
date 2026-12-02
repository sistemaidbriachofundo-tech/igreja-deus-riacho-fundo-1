import { describe, expect, it } from "vitest";
import { pastoralIndicatorPhase, pastoralIndicatorText } from "./pastoral-indicators";

describe("indicadores da Mesa Pastoral", () => {
  it("troca reticências por traço quando a consulta não pode continuar", () => {
    expect(pastoralIndicatorText("loading", null)).toBe("…");
    expect(pastoralIndicatorText("unavailable", null)).toBe("—");
    expect(pastoralIndicatorText("ready", null)).toBe("—");
    expect(pastoralIndicatorText("ready", 12)).toBe("12");
    expect(pastoralIndicatorPhase({ hasToken: false, elapsedMs: 0, settled: false })).toBe("unavailable");
  });

  it("não transforma ausência de dado em zero", () => {
    expect(pastoralIndicatorText("ready", 0)).toBe("0");
    expect(pastoralIndicatorText("unavailable", 4)).toBe("4");
  });
});
