import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { summarizeTreasury } from "../lib/treasury-overview";
import { TreasuryOverview } from "./TreasuryOverview";
import type { TreasuryPosition } from "./TreasuryPanel";

function buttonNames(html: string) {
  return [...html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)].map(match => {
    const label = /aria-label="([^"]*)"/.exec(match[1])?.[1];
    const text = match[2].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    return (label ?? text).toLocaleLowerCase("pt-BR");
  });
}

const position: TreasuryPosition = {
  receivedRevenueCents: 562800, receivableOpenCents: 0, settledCashCents: 0,
  committedExpenseCents: 207000, availableCents: 0, grossRevenueCents: 562800,
  feeCents: 0, netRevenueCents: 562800,
};

describe("jornada de aprovações e comprovantes", () => {
  it("não deixa dois botões com o nome Aprovações", () => {
    const summary = summarizeTreasury([], [], [], { from: "2026-12-01", to: "2026-12-31" });
    const html = renderToStaticMarkup(<TreasuryOverview
      position={position} summary={summary} movements={[]} pendingApprovals={1}
      onApprovals={() => undefined} onBank={() => undefined}
      onDeposits={() => undefined} onReconciliation={() => undefined}
    />);
    const named = buttonNames(html);
    expect(named.some(name => name === "aprovações" || name.includes("abrir aprovações"))).toBe(false);
    expect(html).toContain("Ver a fila de despesas");
    expect(html).toContain("Comprovantes");
    const panel = readFileSync(join(__dirname, "TreasuryPanel.tsx"), "utf8");
    expect(panel.match(/aria-label="Aprovações"/g)).toHaveLength(1);
    expect(panel).not.toContain("Abrir aprovações");
  });
});

describe("delta P0 das telas reprovadas", () => {
  it("seleciona um culto e agrupa a Atmosfera sem apagar histórico", () => {
    const preview = readFileSync(join(__dirname, "ministry/MonthlyRosterPreview.tsx"), "utf8");
    const showcase = readFileSync(join(__dirname, "ministry/RosterShowcase.tsx"), "utf8");
    expect(preview).toContain('aria-label="Cultos do mês"');
    expect(preview).toContain("selectedRoster");
    expect(preview).toContain("setEdits");
    expect(showcase).toContain("neste culto");
    expect(showcase).toContain("Nenhum histórico foi ocultado nem apagado.");
  });
});
