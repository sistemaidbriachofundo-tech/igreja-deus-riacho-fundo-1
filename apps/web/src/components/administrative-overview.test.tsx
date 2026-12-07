import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { AdministrativeOverview } from "./AdministrativeOverview";
import type { IndicatorCounts } from "./PersonaHome";

const counts: IndicatorCounts = {
  membershipsActive: 48,
  membershipsPending: 3,
  visitorsActive: null,
  admissionsOpen: 4,
  transfersOpen: null,
  pastoralOpen: null,
  ministriesTotal: null,
  ministriesPublished: null,
  eventsPublished: null,
  eventsPublishedUpcoming: null,
  rostersDraft: 2,
  rostersPublished: 6,
  rosterAssignmentsPending: 4,
};

describe("painel executivo da administração", () => {
  it("mostra só os indicadores já existentes e as rotas de cada um", () => {
    const html = renderToStaticMarkup(
      <AdministrativeOverview
        counts={counts}
        distribution={[{ status: "ACTIVE", count: 48 }, { status: "INACTIVE", count: 7 }]}
        admissions={[]}
        events={[]}
        treasuryPosition={null}
        loading={false}
        partial={false}
        signedOut={false}
        onRefresh={() => undefined}
      />,
    );
    expect(html).toContain("Governança Ministerial");
    expect(html).toContain("Indicadores");
    expect(html).toContain("Pendências de escala");
    expect(html).toContain("Membros ativos");
    expect(html).toContain("Membros inativos");
    expect(html).toContain("Em admissão");
    expect(html).toContain("Escalas publicadas");
    expect(html).not.toContain("87%");
    expect(html).not.toContain("412");
    for (const href of [
      "/app/secretaria/pessoas/?situacao=ACTIVE",
      "/app/secretaria/pessoas/?situacao=INACTIVE",
      "/app/secretaria/admissoes/",
      "/app/ministerios/",
      "/app/secretaria/indicadores/",
      "/app/eventos-gestao/",
    ]) {
      expect(html).toContain(href);
    }
  });

  it("mantém o calendário tocável no celular e o foco visível", () => {
    const css = readFileSync(join(__dirname, "administrative-overview.module.css"), "utf8");
    expect(css).toContain("min-height: 44px");
    expect(css).toContain("outline: 3px solid #705020");
    const narrow = css.slice(css.indexOf("@media (max-width: 1120px)"));
    expect(narrow).toContain(".calendar button { min-height: 44px; }");
  });
});
