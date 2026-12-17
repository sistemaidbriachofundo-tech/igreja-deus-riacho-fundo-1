import { renderToStaticMarkup } from "react-dom/server";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  REGISTRATION_INVALID_DETAIL, REGISTRATION_INVALID_TITLE, REGISTRATION_MISSING_DETAIL, REGISTRATION_MISSING_TITLE,
  REGISTRATION_TIMEOUT_TITLE,
} from "../../lib/public-event-registration";

const search = vi.hoisted(() => ({ value: "" }));

vi.mock("next/link", () => ({
  default: ({ href, children, ...props }: { href: string; children: ReactNode }) =>
    <a href={href} {...props}>{children}</a>,
}));

vi.mock("next/navigation", () => ({
  usePathname: () => "/eventos/inscricao/",
  useSearchParams: () => new URLSearchParams(search.value),
  useRouter: () => ({ push: () => undefined, replace: () => undefined, prefetch: () => undefined }),
}));

import { PublicEventRegistration, RegistrationLoadFailure, RegistrationWithoutEvent } from "./PublicEventRegistration";

describe("TELA-EVENTOS-INSCRICAO", () => {
  beforeEach(() => { search.value = ""; });

  it("sem o parâmetro evento mostra Voltar à agenda na hora e não um formulário", () => {
    const html = renderToStaticMarkup(<RegistrationWithoutEvent />);
    const opened = renderToStaticMarkup(<PublicEventRegistration />);
    for (const view of [html, opened]) {
      expect(view).toContain("Voltar à agenda");
      expect(view).toContain('href="/#agenda"');
      expect(view).toContain("Inscrição em evento");
      expect(view).toContain(REGISTRATION_MISSING_TITLE);
      expect(view).toContain(REGISTRATION_MISSING_DETAIL);
      expect(view).not.toContain("Carregando evento");
      expect(view).not.toContain("Faça sua inscrição");
      expect(view).not.toContain('name="name"');
      expect(view).not.toContain("Continuar para o pagamento");
    }
  });

  it("slug inválido explica o endereço e não inventa inscrição", () => {
    search.value = "evento=Evento%20Inexistente";
    const html = renderToStaticMarkup(<PublicEventRegistration />);
    expect(html).toContain("Voltar à agenda");
    expect(html).toContain(REGISTRATION_INVALID_TITLE);
    expect(html).toContain(REGISTRATION_INVALID_DETAIL);
    expect(html).not.toContain("Carregando evento");
    expect(html).not.toContain("Faça sua inscrição");
    expect(html).not.toContain('name="name"');
  });

  it("slug válido entra em carregamento e ainda não mostra o formulário", () => {
    search.value = "evento=culto-da-familia";
    const html = renderToStaticMarkup(<PublicEventRegistration />);
    expect(html).toContain("Voltar à agenda");
    expect(html).toContain("Carregando evento");
    expect(html).not.toContain(REGISTRATION_MISSING_TITLE);
    expect(html).not.toContain("Faça sua inscrição");
  });

  it("tempo esgotado ou falha oferece nova tentativa e não abre o formulário", () => {
    const html = renderToStaticMarkup(
      <RegistrationLoadFailure title={REGISTRATION_TIMEOUT_TITLE} onRetry={() => undefined} />,
    );
    expect(html).toContain(REGISTRATION_TIMEOUT_TITLE);
    expect(html).toContain("Tentar novamente");
    expect(html).toContain("voltar à agenda");
    expect(html).not.toContain("Faça sua inscrição");
    expect(html).not.toContain('name="name"');
    expect(html).not.toContain("Carregando evento");
  });
});
