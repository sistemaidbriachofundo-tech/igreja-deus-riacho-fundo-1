/** Tempo máximo em que uma mesa pode permanecer em “carregando” sem resposta. */
export const SURFACE_LOAD_TIMEOUT_MS = 12_000;

export type SurfaceLoadPhase = "loading" | "ready" | "unavailable";

/**
 * Sem sessão ou depois do tempo limite, a tela deixa de mostrar reticências.
 * Um resultado que chegou permanece pronto, mesmo que o relógio já tenha passado.
 */
export function surfaceLoadPhase(input: {
  hasToken: boolean;
  elapsedMs: number;
  settled: boolean;
}): SurfaceLoadPhase {
  if (!input.hasToken) return "unavailable";
  if (input.settled) return "ready";
  if (input.elapsedMs >= SURFACE_LOAD_TIMEOUT_MS) return "unavailable";
  return "loading";
}
