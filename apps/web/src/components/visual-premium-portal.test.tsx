import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { AppShell } from "./AppShell";
import { LoginResume } from "./LoginScreen";
import { PersonaBoard } from "./PersonaHome";
import { FriendshipGroupsView } from "./PublishedFriendshipGroups";
import { ConnectionJourney } from "./serving/ConnectionJourney";
import type { AuthUser } from "../lib/api";

const originalHml = process.env.NEXT_PUBLIC_HML_ENABLED;

afterEach(() => {
  if (originalHml === undefined) delete process.env.NEXT_PUBLIC_HML_ENABLED;
  else process.env.NEXT_PUBLIC_HML_ENABLED = originalHml;
});

function read(path: string) {
  return readFileSync(new URL(path, import.meta.url), "utf8");
}

describe("visual premium do portal do membro e do site público", () => {
  it("coloca a escala na frente e reduz a pilha de cartões do membro", () => {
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
    expect(html).toContain('data-priority="membro"');
    expect(html).toContain('data-layout="membro"');
    expect(html).toContain("Carregando sua escala");
    expect(html).not.toContain("Consulte o período da pesquisa");
    expect(html).not.toContain("Ainda não há carteirinha emitida");
    expect(html).not.toContain("wa.me");
    expect(html).toContain("<summary>Trilha da Conexão</summary>");
    const nav = html.slice(actions, html.indexOf("</nav>", actions));
    expect(nav.indexOf("Minha escala")).toBeLessThan(nav.indexOf("Abrir carteirinha"));
    expect(nav).toContain("Ver eventos");
    expect(nav).toContain("Grupos de Amizade");
    expect(nav).toContain("Disponibilidade");
    expect(nav).not.toContain("Trilha da Conexão");
  });

  it("reserva confirmar e recusar para a escala pendente, e a carteirinha só quando existe", () => {
    const home = read("PersonaHome.tsx");
    expect(home).toContain("Confirmar presença");
    expect(home).toContain("Não posso servir");
    expect(home).toContain('mesa.card.state !== "absent"');
    expect(home).not.toContain("wa.me");
    const css = read("persona-home.module.css");
    expect(css).toContain("min-height: 44px");
    expect(css).toContain("max-width: 390px");
    expect(css).toContain("max-width: 360px");
    expect(css).toContain("overflow-x: clip");
    expect(css).toContain("focus-visible");
  });

  it("explica a retomada do evento ou do grupo no login, sem telefone", () => {
    const event = renderToStaticMarkup(<LoginResume event group={false} />);
    const group = renderToStaticMarkup(<LoginResume event={false} group />);
    const idle = renderToStaticMarkup(<LoginResume event={false} group={false} />);
    expect(event).toContain("Retomando a inscrição");
    expect(event).toContain("inscrição do evento");
    expect(group).toContain("Retomando o grupo");
    expect(group).toContain("pedir participação");
    expect(idle).toBe("");
    expect(event + group).not.toMatch(/wa\.me|telefone|\+55/i);
    const css = read("login-screen.module.css");
    expect(css).toContain(".resume");
    expect(css).toContain("focus-visible");
  });

  it("mantém o pedido interno do grupo público como chamada principal", () => {
    const html = renderToStaticMarkup(<FriendshipGroupsView view={{ status: "ready", groups: [] }} />);
    expect(html).toContain("Encontrar um grupo");
    expect(html).toContain("Grupos de Amizade");
    expect(html).not.toContain("wa.me");
    const css = read("../app/home-institutional.module.css");
    expect(css).toContain("friendshipCta");
    expect(css).toContain("max-width: 390px");
    expect(css).toContain("min-height: 44px");
    expect(css).toContain("focus-visible");
  });

  it("deixa a trilha do convidado com estado, alvo e retomada visível", () => {
    const html = renderToStaticMarkup(<ConnectionJourney />);
    expect(html).toContain('data-journey="loading"');
    expect(html).toContain("Carregando trilha");
    const source = read("serving/ConnectionJourney.tsx");
    expect(source).toContain("styles.retry");
    expect(source).toContain("Inscrever-me na Trilha");
    const guest = read("../app/app/convidado/page.tsx");
    expect(guest).toContain("Ver eventos e minhas inscrições");
    expect(guest).toContain("avisos chegam no aplicativo");
    expect(guest).not.toContain("wa.me");
    const css = read("serving/connection-journey.module.css");
    expect(css).toContain("min-height: 44px");
    expect(css).toContain("max-width: 390px");
    expect(css).toContain("focus-visible");
  });

  it("empilha a inscrição pública e os eventos do membro sem faixa horizontal no celular", () => {
    const registration = read("events-management/PublicEventRegistration.tsx");
    const events = read("events-management/MemberEvents.tsx");
    const css = read("events-management/public-event-registration.module.css");
    expect(registration).toContain("noticePage");
    expect(registration).toContain("Entrar para se inscrever");
    expect(events).toContain("Você ainda não tem inscrições");
    expect(events).not.toContain("wa.me");
    expect(css).toContain("overflow-x: visible");
    expect(css).toContain("max-width: 390px");
    expect(css).toContain("focus-visible");
    const agenda = read("public-live.module.css");
    expect(agenda).toContain("min-height: 44px");
    expect(agenda).toContain("color: #e4dfd8");
    const nav = read("portal-design-system.module.css");
    expect(nav).toContain("max-width: 980px");
    expect(nav).not.toContain("max-width: 690px");
  });
});
