import { Workbook } from "exceljs";
import { describe, expect, it } from "vitest";
import type { MinistryEscala } from "./ministry-presentation";
import { rosterXlsx } from "./roster-xlsx";

describe("Excel da escala", () => {
  it("grava nome, setor, zona e lado e omite identificador", async () => {
    const roster: MinistryEscala = {
      id: "escala-jan",
      moduleId: "recepcao",
      title: "Culto de janeiro",
      serviceAt: "2027-01-03T13:00:00.000Z",
      status: "PUBLISHED",
      functions: ["Recepção"],
      assignedCount: 1,
      positions: [{
        id: "pos",
        label: "Recepção",
        requiresCouple: false,
        sector: "Entrada",
        zone: "A",
        side: "Direito",
        assignments: [{
          id: "a1",
          personId: "rf1iso_p_recepcao_01",
          partnerPersonId: "",
          status: "CONFIRMED",
          personName: "rf1iso_p_recepcao_01",
          partnerName: "",
        }],
      }],
    };
    const blob = await rosterXlsx([roster], "Atmosfera", new Map([["recepcao", "Recepção"]]), new Map([["rf1iso_p_recepcao_01", "Helena Souza"]]));
    const book = new Workbook();
    await book.xlsx.load(await blob.arrayBuffer());
    const sheet = book.getWorksheet("Escalas");
    expect(sheet).toBeTruthy();
    const values = JSON.stringify(sheet?.getSheetValues());
    expect(values).toContain("Helena Souza");
    expect(values).toContain("Entrada");
    expect(values).toContain("Direito");
    expect(values).toContain("Recepção");
    expect(values).not.toContain("rf1iso_p_recepcao_01");
  });
});
