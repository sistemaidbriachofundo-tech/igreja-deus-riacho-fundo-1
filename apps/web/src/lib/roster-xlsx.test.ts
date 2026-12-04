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

  it("grava o culto de Louvor em português e a função aberta", async () => {
    const roster: MinistryEscala = {
      id: "louvor-qui",
      moduleId: "louvor",
      title: "Louvor · sunday_evening",
      serviceAt: "2026-12-06T22:00:00.000Z",
      status: "DRAFT",
      functions: ["Guitarra"],
      assignedCount: 0,
      positions: [{
        id: "guitarra",
        label: "Guitarra",
        requiresCouple: false,
        assignments: [],
      }],
    };
    const blob = await rosterXlsx([roster], "Louvor", new Map([["louvor", "Louvor"]]), new Map());
    const book = new Workbook();
    await book.xlsx.load(await blob.arrayBuffer());
    const values = JSON.stringify(book.getWorksheet("Escalas")?.getSheetValues());
    expect(values).toContain("domingo à noite");
    expect(values).toContain("Guitarra");
    expect(values).toContain("Vaga livre");
    expect(values).not.toContain("sunday_evening");
  });

  it("deixa o culto e a função em português no arquivo que o Node lê sem descompactar", async () => {
    const roster: MinistryEscala = {
      id: "legado-qui",
      moduleId: "louvor",
      title: "Louvor · thursday_evening",
      serviceAt: "2026-12-03T22:00:00.000Z",
      status: "PUBLISHED",
      functions: ["Ministro de louvor"],
      assignedCount: 0,
      positions: [{
        id: "ministro",
        label: "Ministro de louvor",
        requiresCouple: false,
        assignments: [],
      }],
    };
    const blob = await rosterXlsx([roster], "Louvor (demo)", new Map(), new Map());
    const packed = await blob.arrayBuffer();
    const raw = Buffer.from(packed).toString("latin1");
    expect(Buffer.from(packed).subarray(0, 2).toString()).toBe("PK");
    expect(raw).toContain("quinta-feira");
    expect(raw).toContain("Ministro de louvor");
    expect(raw).not.toContain("thursday_evening");
    const book = new Workbook();
    await book.xlsx.load(packed);
    const values = JSON.stringify(book.getWorksheet("Escalas")?.getSheetValues());
    expect(values).toContain("quinta-feira à noite");
    expect(values).toContain("Ministro de louvor");
  });
});
