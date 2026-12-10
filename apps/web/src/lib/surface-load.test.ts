import { describe, expect, it } from "vitest";
import { SURFACE_LOAD_TIMEOUT_MS, surfaceLoadPhase } from "./surface-load";

describe("fase de carregamento das mesas", () => {
  it("não deixa reticências quando não há sessão", () => {
    expect(surfaceLoadPhase({ hasToken: false, elapsedMs: 0, settled: false })).toBe("unavailable");
    expect(surfaceLoadPhase({ hasToken: false, elapsedMs: 30_000, settled: false })).toBe("unavailable");
  });

  it("mostra carregando só enquanto a consulta ainda cabe no tempo", () => {
    expect(surfaceLoadPhase({ hasToken: true, elapsedMs: 0, settled: false })).toBe("loading");
    expect(surfaceLoadPhase({ hasToken: true, elapsedMs: SURFACE_LOAD_TIMEOUT_MS - 1, settled: false })).toBe("loading");
    expect(surfaceLoadPhase({ hasToken: true, elapsedMs: SURFACE_LOAD_TIMEOUT_MS, settled: false })).toBe("unavailable");
  });

  it("mantém o resultado que chegou, mesmo depois do tempo", () => {
    expect(surfaceLoadPhase({ hasToken: true, elapsedMs: SURFACE_LOAD_TIMEOUT_MS + 5_000, settled: true })).toBe("ready");
  });
});
