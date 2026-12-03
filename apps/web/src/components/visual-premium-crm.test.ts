import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(__dirname);

function source(path: string) {
  return readFileSync(join(root, path), "utf8");
}

describe("CRM visual de Secretaria, Pastoral e Discipulado", () => {
  it("mostra quatro indicadores na mesa pastoral e o detalhe da trilha ao lado da lista", () => {
    const pastoral = source("PastoralExecutiveDashboard.tsx");
    expect(pastoral).toContain('["admissions", "expenses", "cases", "birthdaysToday"]');
    expect(pastoral).toContain('["admissions", "expenses", "members", "pendingMembers"]');
    const journey = source("JourneyOperations.tsx");
    expect(journey).toContain("rosterLayout");
    expect(journey).toContain('aria-label="Acompanhamento individual"');
    expect(journey).toContain("Discipulador");
    expect(journey).toContain('"/mentors"');
  });

  it("abre uma ordem de culto por vez, com a sequência editorial", () => {
    const desk = source("pastoral/ServiceOrderDesk.tsx");
    const styles = source("pastoral/service-order.module.css");
    expect(desk).toContain("s.roster");
    expect(desk).toContain("s.sheet");
    expect(desk).toContain("Aprovar roteiro");
    expect(desk).toContain("Modo culto");
    expect(styles).toContain("counter(etapa");
    expect(styles).toContain("@media(max-width:720px)");
    expect(desk).not.toMatch(/wa\.me/i);
  });

  it("mantém o aviso de aniversário sem abrir WhatsApp e sem desfazer o canal interno", () => {
    const birthdays = source("secretaria/BirthdaysDesk.tsx");
    expect(birthdays).toContain("não abre WhatsApp");
    expect(birthdays).toContain('"/reports/birthday-whatsapp"');
    expect(birthdays).toContain("Nenhum WhatsApp externo é aberto");
    expect(birthdays).not.toMatch(/wa\.me/i);
    expect(source("secretaria/birthdays-desk.module.css")).toContain("min-height: 44px");
  });

  it("usa carvão, alvo de 44 px e seta própria nos filtros da conexão", () => {
    const styles = source("connection-desk.module.css");
    expect(styles).toContain("#171717");
    expect(styles).toContain("min-height: 44px");
    expect(styles).toContain("appearance: none");
    expect(styles).toContain("@media (max-width: 800px)");
    const desk = source("ConnectionDesk.tsx");
    expect(desk).toContain('name="publicListed"');
    expect(desk).toContain("região aproximada");
    expect(desk).not.toMatch(/wa\.me/i);
  });
});
