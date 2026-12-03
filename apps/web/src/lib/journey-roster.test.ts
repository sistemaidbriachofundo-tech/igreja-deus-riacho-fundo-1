import { describe, expect, it } from "vitest";
import { filterRoster, pageOf, type RosterRow } from "./journey-roster";

const rows: RosterRow[] = [
  { id: "1", personName: "Ana Lima", status: "ACTIVE", mentorPersonId: "m1", mentorName: "Marta", currentStageId: "s1" },
  { id: "2", personName: "Bruno Dias", status: "ACTIVE", mentorPersonId: null, mentorName: null, currentStageId: "s2" },
  { id: "3", personName: "Clara Nunes", status: "COMPLETED", mentorPersonId: "m1", mentorName: "Marta", currentStageId: "s1" },
];

describe("roster da trilha", () => {
  it("filtra por nome, situação, mentor e etapa sem listar a turma inteira", () => {
    expect(filterRoster(rows, { query: "bru", status: "", mentor: "all", stageId: "" }).map(row => row.id)).toEqual(["2"]);
    expect(filterRoster(rows, { query: "marta", status: "ACTIVE", mentor: "with", stageId: "s1" }).map(row => row.id)).toEqual(["1"]);
    expect(filterRoster(rows, { query: "", status: "", mentor: "without", stageId: "" }).map(row => row.id)).toEqual(["2"]);
  });

  it("pagina a seleção e não devolve a página além do fim", () => {
    const page = pageOf(rows, 2, 2);
    expect(page).toMatchObject({ page: 2, pages: 2, total: 3 });
    expect(page.items.map(row => row.id)).toEqual(["3"]);
    expect(pageOf(rows, 9, 2).page).toBe(2);
  });
});
