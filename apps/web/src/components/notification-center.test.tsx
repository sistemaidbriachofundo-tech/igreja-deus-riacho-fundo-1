import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { NotificationCenter } from "./NotificationCenter";

describe("sino de notificações", () => {
  it("mostra o sino fechado, com diálogo anunciado e sem destino externo", () => {
    const html = renderToStaticMarkup(<NotificationCenter
      userId="pessoa-teste"
      icon={<span>sino</span>}
      closeIcon={<span>fechar</span>}
      categoryIcons={{}}
    />);
    expect(html).toContain('aria-label="Notificações"');
    expect(html).toContain('aria-haspopup="dialog"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain("role=\"dialog\"");
    expect(html).not.toContain("example.test");
  });
});
