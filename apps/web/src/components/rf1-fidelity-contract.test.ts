import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(__dirname);

function source(path: string) {
  return readFileSync(join(root, path), "utf8");
}

describe("contrato visual RF1 sobre o produto atual", () => {
  it("mantém a casca vigente e a densidade pedida, sem trocar a paleta", () => {
    const shell = source("app-shell.module.css");
    expect(shell).toContain("grid-template-columns: 208px minmax(0, 1fr)");
    expect(shell).toContain("min-height: 66px");
    expect(shell).toContain("--shell-forest: #171717");
    expect(shell).toContain("--shell-highlight: #c9a76b");
    expect(shell).toContain("--app-canvas: #f5f6f7");
    expect(shell).toContain("--app-max: 1480px");
    expect(shell).toContain("padding: 18px 28px 32px");
    expect(shell).not.toContain("font-family: Inter");
  });

  it("compõe a mesa de Louvor sem regravar vagas", () => {
    const view = source("ministry/RosterShowcase.tsx");
    const css = source("ministry/roster-showcase.module.css");
    expect(view).toContain('data-louvor={louvor ? "true" : undefined}');
    expect(view).toContain("Sortear mês");
    expect(view).toContain("Salvar rascunho");
    expect(view).toContain("void saveDraft()");
    expect(view).toContain("persistRosterDraft");
    expect(view).not.toContain('setTool("draw")}>Salvar rascunho');
    expect(view).toContain("Publicar mês");
    expect(view).toContain("Revisão do culto");
    expect(view).toContain("Recalcular");
    expect(css).toContain("grid-template-columns: 245px minmax(0, 1fr) 258px");
    expect(css).toContain("height: 354px");
    expect(css).toContain("@media (max-width: 880px)");
    expect(view).not.toContain("189");
  });

  it("mantém Conexão na própria rota, com as âncoras já renderizadas", () => {
    const desk = source("ConnectionDesk.tsx");
    const journey = source("JourneyOperations.tsx");
    expect(desk).toContain('id="trilha"');
    expect(desk).toContain('id="grupos"');
    expect(desk).toContain('id="pedidos"');
    expect(desk).not.toContain("deskTab");
    expect(desk).not.toContain('aria-label="Conexão"');
    expect(desk).toContain("Gerenciar trilhas");
    expect(desk).toContain("Matricular");
    expect(desk).toContain("canLeadGroups &&");
    expect(journey).toContain("Pendências da caminhada");
    expect(journey).not.toContain("Atenção da secretaria");
    expect(journey).toContain('aria-label="Visões do acompanhamento"');
    expect(journey).toContain("enrollmentUpdated");
    expect(journey).not.toMatch(/>\s*Mentor\s*</);
    expect(desk).not.toContain("WhatsApp como notificação");
  });

  it("usa o saldo real da tesouraria e o cartão da próxima escala do membro", () => {
    const treasury = source("TreasuryOverview.tsx");
    const treasuryCss = source("treasury-overview.module.css");
    const member = source("serving/member-schedule.module.css");
    const space = source("serving/ServingWorkspace.tsx");
    expect(treasury).toContain("formatBRL(periodGross)");
    expect(treasury).toContain("formatBRL(expense)");
    expect(treasuryCss).toContain("background: #171717");
    expect(treasuryCss).toContain("minmax(0, 1.25fr) minmax(220px, .75fr)");
    expect(treasuryCss).toContain("300px");
    expect(member).toContain("background: #184f43");
    expect(member).toContain("border-radius: 16px");
    expect(member).toContain("padding: 19px");
    expect(space).toContain("Carteirinha");
    expect(space).toContain("Oração");
    expect(space).not.toContain("wa.me");
  });
});
