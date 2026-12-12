import { afterEach, describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { AppShell } from "./AppShell";
import { CredentialCards, type CredentialPreviewProps } from "./HmlPhaseOne";
import { PersonaBoard, dashboardPaths, parseIndicatorCounts, parseOwnCard, parseEntries, parseAssignments, deskKeyFor, readFailure } from "./PersonaHome";
import { ApiRequestError, type AuthUser } from "../lib/api";

const originalHml = process.env.NEXT_PUBLIC_HML_ENABLED;

afterEach(() => {
  if (originalHml === undefined) delete process.env.NEXT_PUBLIC_HML_ENABLED;
  else process.env.NEXT_PUBLIC_HML_ENABLED = originalHml;
});

function account(role: string, email = `${role.toLowerCase()}@example.test`): AuthUser {
  return { userId: `u-${role}`, personId: `p-${role}`, email, grants: [{ roleCode: role }] };
}

function board(role: string) {
  process.env.NEXT_PUBLIC_HML_ENABLED = "true";
  return renderToStaticMarkup(
    <AppShell active="visao" meta="Início" viewer={account(role)}>
      <PersonaBoard />
    </AppShell>,
  );
}

const TITLES: Record<string, string> = {
  PLATFORM_ADMIN: "Governança Ministerial",
  SECRETARIA: "Mesa da secretaria",
  PASTOR: "Mesa Pastoral",
  TESOURARIA: "Mesa da tesouraria",
  LIDER_MINISTERIO: "Mesa da liderança",
  MEMBRO: "Seu espaço",
  EDITOR_SITE: "Mesa de edição",
  PUBLICADOR_SITE: "Mesa de publicação",
};

describe("mesa por persona", () => {
  it.each(Object.keys(TITLES))("abre a mesa de %s sem jargão e sem valor inventado", role => {
    const html = board(role);
    expect(html).toContain(TITLES[role]);
    expect(html).not.toContain("Ambiente de homologação");
    if (role === "PASTOR") {
      // A página /app/ do Pastor É a própria Mesa Pastoral, e não uma lista de atalhos.
      expect(html).toContain("Prioridades de hoje");
      expect(html).toContain("Cuidado pastoral");
      expect(html).toContain("Visão da congregação");
      expect(html).toContain('aria-label="Indicadores da Mesa Pastoral"');
      expect(html).not.toContain("Abrir mesa pastoral");
    } else expect(html).toContain(`data-desk="${deskKeyFor([role])}"`);
    expect(html).not.toMatch(/endpoint|schema|PostgreSQL|CHURCH OS|\b501\b|roster/i);
    expect(html).not.toContain("R$");
    expect(html).not.toContain("87%");
    expect(html).not.toContain("412");
    expect(html).not.toContain("/app/operacao/");
    expect(html.match(/>Sair</g)).toHaveLength(1);
    if (role === "MEMBRO") expect(html).toContain('data-layout="membro"');
    else if (role !== "PASTOR") expect(html).toContain('data-layout="admin"');
    if (role !== "MEMBRO") expect(html).not.toContain("/app/servir/meu-espaco/");
  });

  it("mede menos leituras na mesa e não transforma 401 ou 403 em zero", () => {
    expect(dashboardPaths(["PLATFORM_ADMIN"])).toEqual([
      "/indicators/summary",
      "/indicators/membership",
      "/admissions",
      "/events",
      "/treasury/position",
    ]);
    expect(dashboardPaths(["SECRETARIA"])).toEqual([
      "/indicators/summary",
      "/indicators/membership",
      "/admissions",
      "/ministries",
      "/events",
    ]);
    expect(dashboardPaths(["LIDER_MINISTERIO"])).toEqual([
      "/indicators/summary",
      "/ministries",
      "/events",
    ]);
    expect(dashboardPaths(["MEMBRO"])).toEqual(["/rosters/me", "/credentials/me"]);
    expect(dashboardPaths(["TESOURARIA"])).toEqual(["/ledger/accounts", "/ledger/entries"]);
    expect(dashboardPaths(["EDITOR_SITE"])).toEqual(["/cms/contents"]);
    expect(readFailure(new ApiRequestError("negado", 403, "forbidden"))).toBe("forbidden");
    expect(readFailure(new ApiRequestError("sessão", 401, "unauthorized"))).toBe("unauthorized");
    expect(readFailure(new ApiRequestError("falha", 500, "http"))).toBe("error");
  });

  it("membro navega para a própria carteirinha, escala e eventos", () => {
    const html = board("MEMBRO");
    const hrefs = [...html.matchAll(/href="([^"]+)"/g)].map(match => match[1] ?? "");
    expect(hrefs.some(href => href.endsWith("/app/membros/carteirinha/"))).toBe(true);
    expect(hrefs.some(href => href.endsWith("/app/servir/meu-espaco/"))).toBe(true);
    expect(hrefs.some(href => href.endsWith("/app/eventos/"))).toBe(true);
    expect(hrefs.some(href => href.endsWith("/app/tesouraria/"))).toBe(false);
    expect(hrefs.some(href => href.endsWith("/app/secretaria/"))).toBe(false);
    expect(hrefs.some(href => href.endsWith("/app/membros/"))).toBe(false);
    expect(hrefs.some(href => href.endsWith("/app/editorial/"))).toBe(false);
    const actionsStart = html.indexOf('aria-label="Ações rápidas"');
    const actionsEnd = html.indexOf("</nav>", actionsStart);
    const focus = html.indexOf('data-member-focus="escala"');
    const scale = html.indexOf('data-featured="minha-escala"');
    expect(actionsStart).toBeGreaterThan(-1);
    expect(focus).toBeGreaterThan(-1);
    expect(scale).toBeGreaterThan(-1);
    expect(focus).toBeLessThan(actionsStart);
    expect(scale).toBeLessThan(actionsStart);
    const actions = html.slice(actionsStart, actionsEnd);
    expect(actions).toContain("Minha escala");
    expect(actions).not.toContain("Trilha da Conexão");
    expect(actions.indexOf("Minha escala")).toBeLessThan(actions.indexOf("Abrir carteirinha"));
    expect(html).toContain("<summary>Trilha da Conexão</summary>");
  });

  it("não transforma campo ausente em zero", () => {
    const counts = parseIndicatorCounts({ counts: { membershipsActive: 4 } });
    expect(counts?.membershipsActive).toBe(4);
    expect(counts?.pastoralOpen).toBeNull();
    expect(counts?.admissionsOpen).toBeNull();
    expect(parseIndicatorCounts({ counts: { membershipsActive: "4" } })?.membershipsActive).toBeNull();
    expect(parseOwnCard({ card: null, qrPayload: "nao-mostrar" })).toEqual({ state: "absent" });
    expect(parseOwnCard({ card: { displayName: "Ana Lima", qrPayload: "opaco" } })).toEqual({ state: "active", name: "Ana Lima" });
    expect(parseEntries({ entries: [{ id: "1", description: "Dízimo", amountCents: 1500 }] })).toEqual([
      { id: "1", title: "Dízimo", detail: "Registrado", amountCents: 1500 },
    ]);
    expect(parseEntries({ entries: [{ id: "2", description: "Sem valor" }] })).toEqual([]);
  });
});

describe("carteirinhas na secretaria", () => {
  it("encaixa o preview da frente C sem desenhar a carteirinha no lugar dele", () => {
    function Preview(props: CredentialPreviewProps) {
      return <p>PREVIEW-{props.personName}-{props.active ? "ativa" : "aguardando"}</p>;
    }
    const html = renderToStaticMarkup(
      <CredentialCards
        busy={false}
        CredentialPreview={Preview}
        onToggle={() => undefined}
        memberships={[{
          id: "m-1",
          status: "ACTIVE",
          joinedAt: "2026-01-15T12:00:00.000Z",
          notes: null,
          activeCredentialId: "c-1",
          person: { id: "p-1", displayName: "João Silva", email: null, status: "ACTIVE", householdId: null },
        }]}
      />,
    );
    expect(html).toContain("PREVIEW-João Silva-ativa");
    expect(html).toContain("Revogar credencial");
    expect(html).not.toContain("qrPayload");
  });
});

describe("agenda pessoal na página inicial", () => {
  it("mostra só compromissos publicados futuros, usa resposta própria e ordena pela data", () => {
    const row = { id:"a", title:"Culto", participation:"assignee", roleLabel:"Recepção", serviceAt:"2027-01-10T13:00:00Z", rosterStatus:"PUBLISHED", status:"PENDING", ministryName:"Atmosfera", ministrySlug:"atmosfera", sameDayConflict:false };
    const payload = {source:"jwt",personId:"p1",assignments:[
      {...row,id:"pending",serviceAt:"2027-01-17T13:00:00Z"},
      {...row,id:"confirmed",ownResponseStatus:"CONFIRMED"},
      {...row,id:"draft",rosterStatus:"DRAFT"},
      {...row,id:"declined",ownResponseStatus:"DECLINED"},
      {...row,id:"closed",rosterStatus:"CLOSED"},
      {...row,id:"past",serviceAt:"2026-01-01T13:00:00Z"}
    ]};
    expect(parseAssignments(payload, Date.parse("2027-01-01T00:00:00Z"))?.map(row=>[row.id,row.response])).toEqual([["confirmed","CONFIRMED"],["pending","PENDING"]]);
    expect(parseAssignments({...payload,source:"other"})).toBeNull();
  });
});
