import { describe, expect, it } from "vitest";
import { RIACHO_LITURGY_TEMPLATE, formatChurchTime, liturgyCaption, liturgySchedule, momentStart } from "./service-order-liturgy";

describe("liturgia de Riacho na interface", () => {
  it("abre o editor com os nove momentos, microfones e equipes, sem pessoa inventada", () => {
    expect(RIACHO_LITURGY_TEMPLATE.map(item => [item.title, item.minutes])).toEqual([
      ["Vídeo Prelúdio", 10],
      ["Louvor e Adoração", 25],
      ["Momento de Acolher", 5],
      ["IDB News", 5],
      ["Generosidade", 5],
      ["Ministério de Louvor / Generosidade", 5],
      ["Pregação e Ministração", 40],
      ["Oração pelas Famílias / Bênção Apostólica", 8],
      ["Instrumental de Despedida", 5],
    ]);
    expect(RIACHO_LITURGY_TEMPLATE.every(item => item.responsible === "A definir")).toBe(true);
    expect(RIACHO_LITURGY_TEMPLATE.map(item => item.microphone).filter(Boolean)).toEqual([
      "Ministro headset", "Diretor handheld", "Avisos/Generosidade handheld", "Avisos/Generosidade handheld",
      "Ministro headset", "Pregador handheld", "Pregador handheld",
    ]);
    expect(JSON.stringify(RIACHO_LITURGY_TEMPLATE)).not.toMatch(/whatsapp|wa\.me/i);
  });

  it("mostra 09h50 só no domingo de manhã", () => {
    const items = RIACHO_LITURGY_TEMPLATE;
    expect(liturgySchedule("2026-12-06T13:00:00.000Z", items)).toMatchObject({
      liturgyStartsAt: "2026-12-06T12:50:00.000Z", preludeBeforeOfficial: true,
    });
    expect(liturgyCaption("2026-12-06T13:00:00.000Z", items)).toBe("Horário oficial: 10:00 · Início do roteiro: 09:50");
    expect(liturgyCaption("2026-12-03T23:00:00.000Z", items)).toBe("Horário oficial: 20:00 · Início do roteiro: 20:00");
    expect(liturgyCaption("2026-12-06T22:00:00.000Z", items)).toBe("Horário oficial: 19:00 · Início do roteiro: 19:00");
    const morning = "2026-12-06T13:00:00.000Z";
    expect(formatChurchTime(new Date(momentStart(morning, items, 0)).toISOString())).toBe("09:50");
    expect(formatChurchTime(new Date(momentStart(morning, items, 1)).toISOString())).toBe("10:00");
    expect(formatChurchTime(new Date(momentStart(morning, items, 3)).toISOString())).toBe("10:30");
    expect(formatChurchTime(new Date(momentStart(morning, items, 7)).toISOString())).toBe("11:25");
  });
});
