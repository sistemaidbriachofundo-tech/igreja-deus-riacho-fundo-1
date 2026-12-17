import { surfaceLoadPhase, type SurfaceLoadPhase } from "./surface-load";

const pt = new Intl.NumberFormat("pt-BR");

export function pastoralIndicatorText(phase: SurfaceLoadPhase, value: number | null): string {
  if (phase === "loading") return "…";
  if (value === null || !Number.isFinite(value)) return "—";
  return pt.format(value);
}

export function pastoralIndicatorPhase(input: {
  hasToken: boolean;
  elapsedMs: number;
  settled: boolean;
}): SurfaceLoadPhase {
  return surfaceLoadPhase(input);
}
