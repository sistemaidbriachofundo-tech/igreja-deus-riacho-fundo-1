import { inflateSync } from "node:zlib";
import type { ServiceOrderDto } from "@idbrf/shared";
import { renderServiceOrderPdf } from "./service-order-pdf";
import type { FloorPost } from "./service-order-planning.domain";

function pdfText(buffer: Buffer): string {
  const marker = Buffer.from("stream\n");
  const streams: string[] = [];
  let cursor = 0;
  while (cursor < buffer.length) {
    const start = buffer.indexOf(marker, cursor);
    if (start < 0) break;
    const end = buffer.indexOf(Buffer.from("\nendstream"), start);
    if (end < 0) break;
    const raw = buffer.subarray(start + marker.length, end);
    try {
      streams.push(inflateSync(raw).toString("latin1"));
    } catch {
      streams.push(raw.toString("latin1"));
    }
    cursor = end + 10;
  }
  return [...streams.join("\n").matchAll(/<([0-9A-Fa-f]+)>/g)]
    .map(match => Buffer.from(match[1], "hex").toString("latin1"))
    .join("");
}

const order: ServiceOrderDto = {
  id: "ordem-ficticia",
  title: "Culto de Domingo — manhã",
  serviceAt: "2026-12-06T13:00:00.000Z",
  notes: "Ensaio. WhatsApp https://wa.me/5561999998888",
  status: "PUBLISHED",
  updatedAt: "2026-12-01T12:00:00.000Z",
  items: [
    { id: "i1", position: 0, title: "Vídeo Prelúdio", minutes: 10, responsible: "A definir", microphone: null, equipment: "Intercessão posicionada", notes: null },
    { id: "i2", position: 1, title: "Louvor e Adoração", minutes: 25, responsible: "Pessoa QA", microphone: "Ministro headset", equipment: "Backstage", notes: null },
  ],
};

const floor: FloorPost[] = [{
  team: "midia", teamLabel: "Mídia", zone: "Cabine", sector: null, position: "Mídia",
  location: "Templo QA", name: "Pessoa QA", status: "CONFIRMED",
}];

describe("PDF da ordem de culto", () => {
  it("distingue horário oficial e roteiro e não imprime WhatsApp", async () => {
    const pdf = await renderServiceOrderPdf(order, floor);
    expect(pdf.subarray(0, 4).toString("ascii")).toBe("%PDF");
    const text = pdfText(pdf);
    expect(text).toContain("Horário oficial");
    expect(text).toContain("Início do roteiro");
    expect(text).toContain("09:50");
    expect(text).toContain("10:00");
    expect(text).toContain("Vídeo Prelúdio");
    expect(text).toContain("Ministro headset");
    expect(text).toContain("MAPA OPERACIONAL");
    expect(text).toContain("Pessoa QA");
    expect(text).not.toMatch(/wa\.me|99999/);
    expect(text).toContain("[contato oculto]");
  });

  it("não antecipa o prelúdio na quinta nem no domingo à noite", async () => {
    const thursday = await renderServiceOrderPdf({ ...order, serviceAt: "2026-12-03T23:00:00.000Z", notes: null, title: "Culto da Família" }, []);
    const night = await renderServiceOrderPdf({ ...order, serviceAt: "2026-12-06T22:00:00.000Z", notes: null, title: "Culto de Domingo — noite" }, []);
    expect(pdfText(thursday)).toContain("20:00");
    expect(pdfText(thursday)).not.toContain("19:50");
    expect(pdfText(night)).toContain("19:00");
    expect(pdfText(night)).not.toContain("18:50");
  });
});
