import { inflateSync } from "node:zlib";
import { renderRosterPdf } from "./roster-pdf";

function pdfText(buffer: Buffer): string {
  const marker = Buffer.from("stream\n");
  const start = buffer.indexOf(marker);
  const end = buffer.indexOf(Buffer.from("\nendstream"));
  const inflated = inflateSync(buffer.subarray(start + marker.length, end)).toString("latin1");
  return [...inflated.matchAll(/<([0-9A-Fa-f]+)>/g)].map(match => Buffer.from(match[1], "hex").toString("latin1")).join("");
}

describe("PDF da escala", () => {
  it("escreve nome, setor, zona e lado e não escreve o identificador", async () => {
    const buffer = await renderRosterPdf({
      title: "Culto de janeiro",
      serviceAt: new Date("2027-01-03T13:00:00.000Z"),
      status: "PUBLISHED",
      ministry: { name: "Atmosfera" },
      module: { name: "Recepção" },
      slots: [{
        roleLabel: "Recepção",
        sector: "Entrada",
        zone: "Norte",
        side: "Esquerdo",
        assignments: [{
          status: "CONFIRMED",
          person: { displayName: "Helena Souza" },
          partner: { displayName: "rf1iso_p_par_01" },
        }],
      }],
    });
    const text = pdfText(buffer);
    expect(text).toContain("Helena Souza");
    expect(text).toContain("Entrada");
    expect(text).toContain("Norte");
    expect(text).toContain("Esquerdo");
    expect(text).not.toContain("rf1iso_p_par_01");
    expect(text).not.toContain("Integrante");
  });

  it("escreve o culto de Louvor em português e a função, sem a chave técnica", async () => {
    const buffer = await renderRosterPdf({
      title: "Louvor · thursday_evening",
      serviceAt: new Date("2026-12-03T23:00:00.000Z"),
      status: "DRAFT",
      ministry: { name: "Louvor" },
      module: { name: "Louvor" },
      slots: [{
        roleLabel: "Bateria",
        sector: null,
        zone: null,
        side: null,
        assignments: [],
      }],
    });
    const text = pdfText(buffer);
    expect(text).toContain("quinta-feira à noite");
    expect(text).toContain("Bateria");
    expect(text).not.toContain("thursday_evening");
  });
});
