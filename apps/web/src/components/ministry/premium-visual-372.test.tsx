import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { EventRegistrationDesk } from "../events-management/EventRegistrationDesk";
import { LouvorFunctionColumns } from "./MonthlyRosterPreview";
import { RosterShowcase } from "./RosterShowcase";

const root = join(__dirname, "..");

describe("visual premium 3/4 — mesa, situação em português e paleta", () => {
  it("mostra equipe, função e integrante na mesma mesa, sem enum inglês", () => {
    const html = renderToStaticMarkup(<RosterShowcase
      ministryId="min-louvor"
      ministryName="Louvor"
      louvor
      volunteerPortal={false}
      shortcut={null}
      onOpen={() => undefined}
      panel={{
        kind: "ready",
        modules: [{ id: "mod-louvor", name: "Louvor" }],
        items: [{
          id: "escala-1",
          moduleId: "mod-louvor",
          title: "Louvor · thursday_evening",
          serviceAt: "2026-12-03T23:00:00.000Z",
          status: "DRAFT",
          functions: ["thursday_evening"],
          assignedCount: 1,
          positions: [{
            id: "vaga-1",
            label: "Ministro de louvor",
            requiresCouple: false,
            assignments: [{
              id: "pessoa-1",
              personId: "pessoa-1",
              partnerPersonId: "",
              status: "CONFIRMED",
              personName: "Helena Souza",
              partnerName: "",
            }],
          }],
        }],
      }}
    />);
    expect(html).toContain("Função e integrantes");
    expect(html).toContain("Ministro de louvor: Helena Souza");
    expect(html).toContain("Rascunho");
    expect(html).toContain("quinta-feira à noite");
    expect(html).not.toContain("thursday_evening");
    expect(html).not.toContain(">DRAFT<");
    expect(html).not.toContain("pessoa-1");
  });

  it("agrupa a simulação por função e mantém o progresso em português", () => {
    const html = renderToStaticMarkup(<LouvorFunctionColumns groups={[{
      label: "thursday_evening",
      open: 1,
      total: 2,
      nodes: <li>Helena Souza</li>,
    }]} />);
    expect(html).toContain('data-louvor-board="functions"');
    expect(html).toContain("quinta-feira à noite");
    expect(html).toContain("1 de 2");
    expect(html).toContain("1 vaga em aberto");
    expect(html).toContain("Helena Souza");
    expect(html).not.toContain("thursday_evening");
  });

  it("abre inscrições com status, credenciamento e filtro", () => {
    const html = renderToStaticMarkup(<EventRegistrationDesk
      event={{
        id: "evt-1", name: "Encontro de jovens", slug: "encontro-de-jovens", status: "PUBLISHED",
        description: "", locationText: "Auditório", startsAt: "2026-12-12T19:00:00.000Z",
      }}
      token="teste"
      accounts={[]}
      canReconcile={false}
      canManage={false}
      onAccountsChanged={async () => undefined}
    />);
    expect(html).toContain("Credenciamento");
    expect(html).toContain("Inscrições do evento");
    expect(html).toContain("Publicado");
    expect(html).toContain("Pix pendentes");
    expect(html).not.toContain(">PUBLISHED<");
  });

  it("usa carvão, branco e dourado discreto nas folhas locais", () => {
    const files = [
      "treasury-panel.module.css",
      "treasury-overview.module.css",
      "expense-approvals.module.css",
      "events-management/event-management.module.css",
      "ministry/roster-showcase.module.css",
      "ministry/monthly-roster-simulation.module.css",
    ];
    for (const file of files) {
      const css = readFileSync(join(root, file), "utf8");
      expect(css, file).toContain("#171717");
      expect(css, file).toContain("#b8956a");
    }
    const simulation = readFileSync(join(root, "ministry/monthly-roster-simulation.module.css"), "utf8");
    expect(simulation).not.toContain("#123429");
    expect(simulation).not.toContain("#d7fa75");
    expect(simulation).toContain("min-height: 44px");
  });
});
