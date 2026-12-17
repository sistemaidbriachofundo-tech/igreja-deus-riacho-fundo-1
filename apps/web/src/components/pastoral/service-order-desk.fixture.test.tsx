import { describe, expect, it } from "vitest";
import { renderAsRole } from "../../lib/test-session";
import { LiturgyFixturePage } from "./liturgy-fixture-page";

describe("roteiro fictício da liturgia de Riacho", () => {
  it("mostra os nove momentos, os dois horários e o mapa sem contato", () => {
    const html = renderAsRole("PASTOR", <LiturgyFixturePage />);
    expect(html).toContain("Vídeo Prelúdio");
    expect(html).toContain("IDB News");
    expect(html).toContain("Oração pelas Famílias / Bênção Apostólica");
    expect(html).toContain("8 min");
    expect(html).toContain("Ministro headset");
    expect(html).toContain("Pregador handheld");
    expect(html).toContain("Avisos/Generosidade handheld");
    expect(html).toContain("Horário oficial: 10:00 · Início do roteiro: 09:50");
    expect(html).toContain("Intercessão posicionada");
    expect(html).toContain("Pessoa QA");
    expect(html).toContain("Estacionamento");
    expect(html).not.toMatch(/whatsapp|wa\.me|\+55/i);
  });
});
