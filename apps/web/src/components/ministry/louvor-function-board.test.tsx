import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LouvorFunctionColumns } from "./MonthlyRosterPreview";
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
