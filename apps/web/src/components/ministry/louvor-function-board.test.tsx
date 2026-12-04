import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { readScopedEscalas } from "../../lib/ministry-presentation";
import { LouvorFunctionColumns, MonthlyRosterPreview } from "./MonthlyRosterPreview";
import { RosterActions } from "./RosterEditor";
import { RosterModuleRulesEditor } from "./RosterModuleRulesEditor";

describe("mesa de Louvor por função", () => {
  it("agrupa o culto por função, mostra a vaga aberta e não publica identificador", () => {
    const html = renderToStaticMarkup(<LouvorFunctionColumns groups={[
      {
        label: "Ministro de louvor", open: 0, total: 1,
        nodes: <li>Helena Souza</li>,
      },
      {
        label: "Bateria", open: 1, total: 1,
        nodes: <li>Falta integrante habilitado</li>,
      },
      {
        label: "Guitarra", open: 0, total: 1,
        nodes: <li>Bruno Luz</li>,
      },
    ]} />);
    expect(html).toContain('data-louvor-board="functions"');
    expect(html).toContain("Ministro de louvor");
    expect(html).toContain("Helena Souza");
    expect(html).toContain("Bateria");
    expect(html).toContain("1 vaga em aberto");
    expect(html).toContain("Falta integrante habilitado");
    expect(html).toContain("Guitarra");
    expect(html).not.toContain("rf1iso_");
    expect(html).not.toContain("personId");
    expect(html).not.toContain("Equipe de Louvor");
    expect(html).not.toContain("thursday_evening");
  });

  it("mostra a função e o motivo na vaga sem habilitado, com o seletor padrão", () => {
    const html = renderToStaticMarkup(<MonthlyRosterPreview
      token="teste" ministryId="louvor" louvor modules={[{ id: "mod", name: "Louvor" }]}
      onRefresh={() => {}} onClose={() => {}}
    />);
    expect(html).toContain('data-control="select"');
    expect(html).toContain("Equipe");
    expect(html).toContain("Louvor");
    expect(html).not.toContain("thursday_evening");
  });
});

describe("rótulo de culto e revisão de vaga ocupada", () => {
  it("traduz o título legado e oferece a função sem trocar a pessoa", () => {
    const items = readScopedEscalas({
      rosters: [{
        id: "qui", ministryId: "louvor", title: "Louvor · thursday_evening",
        serviceAt: "2026-12-03T23:00:00.000Z", status: "DRAFT", slots: [],
      }],
    }, "louvor");
    expect(items?.[0].title).toBe("Louvor · quinta-feira à noite");
    const html = renderToStaticMarkup(<RosterActions
      token="teste" ministryId="louvor" louvor members={[]}
      onRefresh={() => {}} onOpen={() => {}}
      roster={{
        id: "legado", title: "Louvor · quinta-feira à noite", serviceAt: "2027-01-07T23:00:00.000Z",
        status: "DRAFT", functions: ["Equipe de Louvor"], assignedCount: 1,
        positions: [{
          id: "vaga", label: "Equipe de Louvor", requiresCouple: false, assignments: [{
            id: "escalado", personId: "pessoa", partnerPersonId: "", status: "PENDING",
            personName: "Helena Souza", partnerName: "",
          }],
        }],
      }}
    />);
    expect(html).toContain("Helena Souza");
    expect(html).toContain("data-legacy-review");
    expect(html).toContain("Definir função");
    expect(html).toContain('data-control="select"');
    expect(html).toContain("A pessoa permanece");
  });
});

describe("habilitações de Louvor", () => {
  it("mostra as funções, a troca da vaga genérica e a marcação por pessoa", () => {
    const html = renderToStaticMarkup(<RosterModuleRulesEditor
      louvor
      module={{
        id: "mod", name: "Louvor",
        rules: {
          positions: { sunday_morning: [{ label: "Equipe de Louvor", count: 7, couple: false }] },
          qualifications: {}, couples: [], minIntervalDays: 7, maxMonthlyAssignments: 4, substituteInviteLimit: 0,
        },
      }}
      actions={{
        ministryId: "louvor", token: "teste", onRefresh() {}, onOpen() {},
        members: [
          { id: "m-ana", personId: "p-ana", displayName: "Ana Melo", role: "INTEGRANTE", status: "ATIVO" },
          { id: "m-bruno", personId: "p-bruno", displayName: "Bruno Luz", role: "INTEGRANTE", status: "ATIVO" },
        ],
      }}
    />);
    expect(html).toContain("Guitarra");
    expect(html).toContain("Trocar vagas sem função pelo modelo");
    expect(html).toContain("Ana Melo");
    expect(html).toContain("Bruno Luz");
    expect(html).toContain('type="checkbox"');
  });
});
