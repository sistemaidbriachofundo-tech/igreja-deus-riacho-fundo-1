import { renderAccessEmail, renderTransactionalEmailHtml } from "./transactional-email-layout";

describe("transactional email layout", () => {
  it("renderiza HTML de acesso com CTA e marca da igreja", () => {
    const message = renderAccessEmail({
      purpose: "PASSWORD_RESET",
      name: "Gustavo Lopes",
      link: "https://igrejadeusrf1.com.br/redefinir-senha/#token=abc",
      expiresInHours: 1,
    });
    expect(message.subject).toMatch(/Redefina sua senha/);
    expect(message.html).toContain("Redefinir minha senha");
    expect(message.html).toContain("https://igrejadeusrf1.com.br/redefinir-senha/#token=abc");
    expect(message.html).toContain("Igreja de Deus — Riacho Fundo I");
    expect(message.html).toContain("Olá, Gustavo!");
    expect(message.text).toContain("Gustavo");
  });

  it("escapa conteúdo potencialmente perigoso", () => {
    const html = renderTransactionalEmailHtml({
      title: `<script>alert(1)</script>`,
      greeting: `Olá, <b>x</b>!`,
      paragraphs: [`texto & mais`],
      cta: { label: `Ir`, href: `https://example.test/"onclick` },
    });
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain("texto &amp; mais");
  });
});
