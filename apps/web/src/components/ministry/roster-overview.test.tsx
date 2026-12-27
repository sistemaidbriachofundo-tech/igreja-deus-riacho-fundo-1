import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { FormalMember } from "../../lib/ministry-desk";
import type { MinistryEscala } from "../../lib/ministry-presentation";
import { rosterDistribution, rosterFunctionColumns, rosterMatchesSearch, rosterMemberNames } from "../../lib/roster-overview";
import { RosterDistribution, RosterMonthTable } from "./RosterOverview";
import { RosterShowcase } from "./RosterShowcase";

const members: FormalMember[] = [
  { id: "m1", personId: "p1", displayName: "João Almeida", role: "INTEGRANTE", status: "ATIVO" },
  { id: "m2", personId: "p2", displayName: "Maria Souza", role: "INTEGRANTE", status: "ATIVO" },
  { id: "m3", personId: "p3", displayName: "Carlos Lima", role: "INTEGRANTE", status: "ATIVO" },
];

const rosters: MinistryEscala[] = [
  {
    id: "r1", moduleId: "recepcao", title: "Culto de domingo", serviceAt: "2027-01-03T13:00:00.000Z",
    status: "PUBLISHED", functions: ["Porta", "Acolhimento"], assignedCount: 1,
    positions: [
      {
        id: "s1", label: "Porta", requiresCouple: true, sector: "Norte",
        assignments: [
          { id: "a0", personId: "p3", partnerPersonId: "", status: "SUBSTITUTED", personName: "Carlos Lima", partnerName: "" },
          { id: "a1", personId: "p1", partnerPersonId: "p2", status: "CONFIRMED", personName: "João Almeida", partnerName: "Maria Souza", partnerResponseStatus: "PENDING" },
        ],
      },
      { id: "s2", label: "Acolhimento", requiresCouple: false, assignments: [] },
      { id: "s3", label: "Acolhimento", requiresCouple: false, assignments: [] },
    ],
  },
  {
    id: "r2", moduleId: "recepcao", title: "Culto da noite", serviceAt: "2027-02-01T01:00:00.000Z",
    status: "DRAFT", functions: [], assignedCount: 0,
  },
];
const modules = [{
  id: "recepcao", name: "Recepção",
  rules: { positions: {}, qualifications: {}, volunteerIds: ["p1", "p2", "p3"], couples: [], minIntervalDays: 7, maxMonthlyAssignments: 4, substituteInviteLimit: 0 },
}];
const moduleNames = new Map([["recepcao", "Recepção"]]);
const names = rosterMemberNames(members);

describe("visão consolidada das escalas", () => {
  it("agrupa funções repetidas e mostra casais, confirmações e vagas", () => {
    expect(rosterFunctionColumns(rosters).map(column => column.label)).toEqual(["Porta", "Acolhimento"]);
    const html = renderToStaticMarkup(<RosterMonthTable rosters={rosters} moduleNames={moduleNames} names={names} onOpen={() => undefined} />);
    expect(html).toContain("João Almeida");
    expect(html).toContain("Maria Souza");
    expect(html).toContain("A confirmar");
    expect(html).toContain("Setor: Norte");
    expect(html).toContain("2 vagas abertas");
    expect(html).not.toContain("Carlos Lima");
  });

  it("busca sem diferenciar acentos e ignora designações substituídas", () => {
    expect(rosterMatchesSearch(rosters[0], "joao recepcao", moduleNames, names)).toBe(true);
    expect(rosterMatchesSearch(rosters[0], "Carlos", moduleNames, names)).toBe(false);
    expect(rosterMatchesSearch(rosters[0], "sul", moduleNames, names)).toBe(false);
  });

  it("conta os dois integrantes do casal e mostra quem está sem escala", () => {
    const rows = rosterDistribution(rosters, moduleNames, names, members, modules);
    expect(rows.map(row => [row.name, row.entries.length])).toEqual([
      ["João Almeida", 1], ["Maria Souza", 1], ["Carlos Lima", 0],
    ]);
    const html = renderToStaticMarkup(<RosterDistribution rows={rows} onOpen={() => undefined} />);
    expect(html).toContain("Sem escala");
  });

  it("abre o mês do culto indicado no link e preserva as regras fora do Louvor", () => {
    const html = renderToStaticMarkup(<RosterShowcase ministryId="midia" ministryName="Mídia"
      panel={{ kind: "ready", items: rosters, modules, permissions: { scope: "ministry", manageModuleMemberships: true, manageRosterMonth: true } }}
      escalaId="r1" shortcut={null} volunteerPortal={false} onOpen={() => undefined}
      actions={{ token: "synthetic", ministryId: "midia", members, onRefresh() {}, onOpen() {} }} />);
    expect(html).toContain("janeiro de 2027");
    expect(html).toContain('data-louvor="true"');
    expect(html).toContain("Mês completo");
    expect(html).toContain("Por integrante");
    expect(html).toContain("Baixar PDF da escala Culto de domingo");
    expect(html).toContain("WhatsApp");
    expect(html).not.toContain("data-legacy-review");
    expect(html).not.toContain("a vaga precisa de uma função específica");
  });

  it("mantém as regras específicas do Louvor", () => {
    const html = renderToStaticMarkup(<RosterShowcase ministryId="louvor" ministryName="Louvor" louvor
      panel={{ kind: "ready", items: [{ ...rosters[0], status: "DRAFT" }], modules }}
      escalaId="r1" shortcut={null} volunteerPortal={false} onOpen={() => undefined}
      actions={{ token: "synthetic", ministryId: "louvor", members, onRefresh() {}, onOpen() {} }} />);
    expect(html).toContain("data-legacy-review");
    expect(html).toContain("Ver disposição do palco");
  });

  it("mostra os nomes para leitura sem oferecer ações de gestão", () => {
    const html = renderToStaticMarkup(<RosterShowcase ministryId="midia" ministryName="Mídia"
      panel={{ kind: "ready", items: rosters, modules }} escalaId="r1"
      shortcut={null} volunteerPortal={false} onOpen={() => undefined} />);
    expect(html).toContain("João Almeida");
    expect(html).not.toContain("Publicar escala do mês");
    expect(html).not.toContain("Sortear mês");
    expect(html).not.toContain("Baixar PDF");
  });
});
