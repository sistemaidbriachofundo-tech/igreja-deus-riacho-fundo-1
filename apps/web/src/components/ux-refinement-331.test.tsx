import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { AppShell } from "./AppShell";
import { PersonaBoard } from "./PersonaHome";
import { PastoralExecutiveDashboard, pastoralIndicatorNote } from "./PastoralExecutiveDashboard";
import { EditorialFlow, editorialActionLabel } from "./SiteManager";
import { PeopleDirectoryFrame } from "./secretaria/PeopleDirectoryFrame";
import { MemberSpace } from "./serving/MemberSpace";
import type { PersonalAssignment } from "../lib/serving-rosters";
import type { AuthUser } from "../lib/api";

const originalHml = process.env.NEXT_PUBLIC_HML_ENABLED;

afterEach(() => {
  if (originalHml === undefined) delete process.env.NEXT_PUBLIC_HML_ENABLED;
  else process.env.NEXT_PUBLIC_HML_ENABLED = originalHml;
});

const upcoming: PersonalAssignment = {
  id: "escala-1",
  status: "PENDING",
  participation: "assignee",
  roleLabel: "Recepção",
  title: "Culto de domingo",
  serviceAt: new Date(Date.now() + 86_400_000).toISOString(),
  rosterStatus: "PUBLISHED",
  ministryName: "Recepção",
  ministrySlug: null,
  sameDayConflict: false,
};

describe("refino de frontend da frente 331", () => {
  it("mostra a busca e a lista antes dos filtros avançados, que começam recolhidos", () => {
    const html = renderToStaticMarkup(
      <PeopleDirectoryFrame
        heading={<h2>Cadastro de pessoas</h2>}
        search={<input aria-label="Buscar pessoas por nome ou e-mail" />}
        list={<ul aria-label="Pessoas encontradas"><li>Ana Costa</li></ul>}
        advanced={<button type="button">Ativas</button>}
        advancedOpen={false}
        onAdvancedToggle={() => undefined}
      />,
    );
    const search = html.indexOf('aria-label="Buscar pessoas por nome ou e-mail"');
    const list = html.indexOf("data-people-results");
    const filters = html.indexOf("data-advanced-filters");
    expect(search).toBeGreaterThan(-1);
    expect(list).toBeGreaterThan(search);
    expect(filters).toBeGreaterThan(list);
    expect(html.indexOf("Ana Costa")).toBeLessThan(filters);
    expect(html).toContain("Filtros avançados");
    expect(html).not.toMatch(/\sopen(?:=|>)/);
  });

  it("mantém a lista acima dos filtros mesmo quando um critério já está aplicado", () => {
    const html = renderToStaticMarkup(
      <PeopleDirectoryFrame
        heading={<h2>Cadastro</h2>}
        search={<input aria-label="Buscar pessoas por nome ou e-mail" />}
        activeFilters={<button type="button">Limpar busca e filtros</button>}
        list={<p role="status">Nenhuma pessoa encontrada.</p>}
        advanced={<p>Situação das pessoas</p>}
        advancedOpen
        onAdvancedToggle={() => undefined}
      />,
    );
    expect(html).toContain('open=""');
    expect(html.indexOf("Limpar busca e filtros")).toBeLessThan(html.indexOf("data-people-results"));
    expect(html.indexOf("Nenhuma pessoa encontrada.")).toBeLessThan(html.indexOf("data-advanced-filters"));
    expect(html.indexOf("Situação das pessoas")).toBeGreaterThan(html.indexOf("data-advanced-filters"));
  });

  it("legenda o número pastoral em texto, inclusive vazio, erro e carga", () => {
    expect(pastoralIndicatorNote("admissions", null, true)).toBe("Consultando…");
    expect(pastoralIndicatorNote("admissions", null, false)).toBe("Consulta indisponível");
    expect(pastoralIndicatorNote("admissions", 0, false)).toBe("Nenhuma admissão na fila");
    expect(pastoralIndicatorNote("openPrayers", 1, false)).toBe("1 pedido de oração aberto");
    expect(pastoralIndicatorNote("members", 12, false)).toBe("12 membros ativos");
    const pastor = renderToStaticMarkup(<PastoralExecutiveDashboard roles={["PASTOR"]} />);
    expect(pastor).toContain("Consultando…");
    expect(pastor).toContain('aria-busy="true"');
    expect(pastor).toContain("Admissões pendentes");
    expect(pastor).toContain("Pedidos de oração");
    expect(pastor).toMatch(/<button[^>]*disabled/);
    const admin = renderToStaticMarkup(<PastoralExecutiveDashboard roles={["PLATFORM_ADMIN"]} />);
    expect(admin).not.toContain("Pedidos de oração");
    expect(admin).toContain("Despesas pendentes");
  });

  it("coloca Minha escala antes das ações rápidas do membro", () => {
    process.env.NEXT_PUBLIC_HML_ENABLED = "true";
    const account: AuthUser = {
      userId: "u-membro", personId: "p-membro", email: "membro@example.test", grants: [{ roleCode: "MEMBRO" }],
    };
    const html = renderToStaticMarkup(
      <AppShell active="visao" meta="Início" viewer={account}><PersonaBoard /></AppShell>,
    );
    const focus = html.indexOf('data-member-focus="escala"');
    const actions = html.indexOf('aria-label="Ações rápidas"');
    expect(focus).toBeGreaterThan(-1);
    expect(actions).toBeGreaterThan(focus);
    expect(html).toContain("Carregando sua escala");
    expect(html).toContain('data-layout="membro"');
  });

  it("desabilita a resposta da escala e avisa enquanto a ação está em curso", () => {
    const html = renderToStaticMarkup(
      <MemberSpace assignments={[upcoming]} busy notice="" onConfirm={() => undefined} onDecline={() => undefined} />,
    );
    expect(html).toContain('data-featured="true"');
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain("Aguarde…");
    expect(html).not.toContain("Confirmar presença");
    expect(html).toContain('id="escala-escala-1"');
  });

  it("mostra a etapa do editor e impede que o rótulo de publicar apareça sem permissão", () => {
    expect(editorialActionLabel(true, "save", "save")).toBe("Salvando rascunho…");
    expect(editorialActionLabel(true, "publish", "publish")).toBe("Publicando…");
    expect(editorialActionLabel(false, "idle", "publish")).toBe("Publicar página");
    const editor = renderToStaticMarkup(<EditorialFlow dirty saved={false} canPublish={false} />);
    expect(editor).toContain('aria-current="step"');
    expect(editor.indexOf("Editar")).toBeGreaterThan(-1);
    expect(editor.indexOf("Editar")).toBeLessThan(editor.indexOf("Rascunho salvo"));
    expect(editor).toContain('data-publish="restricted"');
    expect(editor).toContain("Publicação restrita");
    const publisher = renderToStaticMarkup(<EditorialFlow dirty={false} saved canPublish />);
    expect(publisher).toContain('data-publish="allowed"');
    expect(publisher).not.toContain("Publicação restrita");
    expect(publisher).toMatch(/aria-current="step"[^>]*>\s*<span>2<\/span>\s*Rascunho salvo/);
  });

  it("mantém o controle do carrossel com alvo de 44 px no celular", () => {
    const css = readFileSync(new URL("./public-live.module.css", import.meta.url), "utf8");
    expect(css).not.toMatch(/width:\s*38px/);
    expect(css).toContain("min-width: 44px");
    expect(css).toContain("min-height: 44px");
  });
});
