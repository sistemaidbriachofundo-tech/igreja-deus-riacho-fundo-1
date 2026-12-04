import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { EscalaPanel } from "../../lib/ministry-presentation";
import { RosterShowcase } from "./RosterShowcase";

const showcase = readFileSync(join(__dirname, "RosterShowcase.tsx"), "utf8");
const preview = readFileSync(join(__dirname, "MonthlyRosterPreview.tsx"), "utf8");

function panel(manageRosterMonth: boolean): EscalaPanel {
  return {
    kind: "ready",
    items: [],
    modules: [{ id: "eq", name: "Louvor" }],
    permissions: { scope: "ministry", manageModuleMemberships: manageRosterMonth, manageRosterMonth },
  };
}

function html(options: { token?: string; manage?: boolean; volunteer?: boolean }) {
  return renderToStaticMarkup(
    <RosterShowcase
      ministryId="min-louvor"
      ministryName="Louvor"
      panel={panel(options.manage ?? false)}
      shortcut={null}
      volunteerPortal={options.volunteer ?? false}
      louvor
      onOpen={() => undefined}
      actions={options.token ? {
        token: options.token,
        ministryId: "min-louvor",
        members: [],
        onRefresh: () => undefined,
        onOpen: () => undefined,
      } : undefined}
    />,
  );
}

describe("Salvar rascunho do Louvor", () => {
  it("não sorteia de novo a partir da barra e grava a simulação revisada", () => {
    const bar = showcase.slice(showcase.indexOf("stickyBar"), showcase.indexOf("stickyBar") + 700);
    expect(bar).toContain("Revisar e salvar rascunho");
    expect(bar).not.toContain("persistRosterDraft");
    expect(bar).not.toContain("simulateRosterMonth");
    const save = preview.slice(preview.indexOf("async function save"), preview.indexOf("async function applyLegacy"));
    expect(save.indexOf("await confirm(")).toBeLessThan(save.indexOf("persistRosterDraft"));
    expect(save).toContain("result.savedRosters");
    expect(save).not.toContain("simulateRosterMonth");
    expect(save).not.toContain("/publish");
  });

  it("mostra o botão só para quem pode gravar o mês", () => {
    expect(html({ token: "sessao", manage: true })).toContain("Revisar e salvar rascunho");
    expect(html({ token: "sessao", manage: false })).not.toContain("Revisar e salvar rascunho");
    expect(html({ manage: true })).not.toContain("Revisar e salvar rascunho");
    expect(html({ token: "sessao", manage: false, volunteer: true })).not.toContain("Revisar e salvar rascunho");
  });

  it("não oferece a gravação quando a escala foi negada", () => {
    const denied = renderToStaticMarkup(
      <RosterShowcase
        ministryId="min-louvor"
        ministryName="Louvor"
        panel={{ kind: "denied", message: "Sem permissão para esta escala." }}
        shortcut={null}
        volunteerPortal={false}
        louvor
        onOpen={() => undefined}
        actions={{ token: "sessao", ministryId: "min-louvor", members: [], onRefresh: () => undefined, onOpen: () => undefined }}
      />,
    );
    expect(denied).toContain("Sem permissão para esta escala.");
    expect(denied).not.toContain("Salvar rascunho");
  });
});
