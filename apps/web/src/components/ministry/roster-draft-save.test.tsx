import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { EscalaPanel } from "../../lib/ministry-presentation";
import { RosterShowcase } from "./RosterShowcase";

const source = readFileSync(join(__dirname, "RosterShowcase.tsx"), "utf8");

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
  it("pede confirmação e grava pela API, sem abrir a simulação no lugar da gravação", () => {
    const body = source.slice(source.indexOf("async function saveDraft"), source.indexOf("async function publishMonth"));
    expect(body).toContain("if (!actions || !canPublishMonth || publishing) return");
    expect(body.indexOf("await confirm(")).toBeLessThan(body.indexOf("persistRosterDraft"));
    expect(body).toContain("actions.onRefresh()");
    expect(body).not.toContain("setTool");
    expect(body).not.toContain("setNotice(\"Rascunho salvo\")");
    expect(source).toContain("onClick={() => void saveDraft()}");
    expect(source).not.toContain('setTool("draw")}>Salvar rascunho');
  });

  it("mostra o botão só para quem pode gravar o mês", () => {
    expect(html({ token: "sessao", manage: true })).toContain("Salvar rascunho");
    expect(html({ token: "sessao", manage: false })).not.toContain("Salvar rascunho");
    expect(html({ manage: true })).not.toContain("Salvar rascunho");
    expect(html({ token: "sessao", manage: false, volunteer: true })).not.toContain("Salvar rascunho");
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
