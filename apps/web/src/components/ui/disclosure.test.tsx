import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Disclosure } from "./Disclosure";

const webSrc = join(__dirname, "..", "..");

describe("controle de abrir e fechar", () => {
  it("usa o chevron do painel, sem a seta nativa do navegador", () => {
    const html = renderToStaticMarkup(<Disclosure label="Comprovantes"><p>Anexo fictício</p></Disclosure>);
    expect(html).toContain("Comprovantes");
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain("aria-controls=");
    expect(html).toContain('type="button"');
    expect(html).toContain("m9 18 6-6-6-6");
    expect(html).not.toContain("<summary");
    expect(html).toContain('hidden=""');
    const css = readFileSync(join(__dirname, "disclosure.module.css"), "utf8");
    expect(css).toContain('toggle[aria-expanded="true"] svg');
    expect(css).toContain("rotate(90deg)");
    expect(css).toContain("min-height: 44px");
    expect(css).toContain(".panel[hidden] { display: none; }");
  });

  it("substitui a seta nativa dos comprovantes na aprovação e na lista de despesas", () => {
    const approvals = readFileSync(join(webSrc, "components/ExpenseApprovals.tsx"), "utf8");
    const treasury = readFileSync(join(webSrc, "components/TreasuryPanel.tsx"), "utf8");
    const planner = readFileSync(join(webSrc, "components/pastoral/ServiceOrderPlannerPanel.tsx"), "utf8");
    for (const source of [approvals, treasury]) {
      expect(source).toContain('label="Comprovantes"');
      expect(source).not.toContain("<summary>Comprovantes</summary>");
    }
    expect(approvals).toContain("Consultando comprovantes…");
    expect(planner).toContain('label="Ver roteiro e responsáveis"');
    expect(planner).not.toContain("<summary>Ver roteiro e responsáveis</summary>");
  });
});
