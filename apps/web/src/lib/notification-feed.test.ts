import { describe, expect, it } from "vitest";
import { markNoticesRead, notificationDeepLink, unreadCount, visibleNotices } from "./notification-feed";

const items = [
  { id: "birthday:n1", href: "/app/pastoral/aniversariantes/", readAt: null },
  { id: "reminder:a", href: "/app/servir/meu-espaco/#escala-a", readAt: "2026-12-02T12:00:00.000Z" },
  { id: "external", href: "https://example.test/phish", readAt: null },
];

describe("central de notificações", () => {
  it("conta só as não lidas, filtra e marca sem reabrir as já lidas", () => {
    expect(unreadCount(items)).toBe(2);
    expect(visibleNotices(items, "unread").map(item => item.id)).toEqual(["birthday:n1", "external"]);
    expect(visibleNotices(items, "all")).toHaveLength(3);
    const read = markNoticesRead(items, ["birthday:n1", "reminder:a", "de-outra-pessoa"], "2026-12-02T15:00:00.000Z");
    expect(read.find(item => item.id === "birthday:n1")?.readAt).toBe("2026-12-02T15:00:00.000Z");
    expect(read.find(item => item.id === "reminder:a")?.readAt).toBe("2026-12-02T12:00:00.000Z");
    expect(unreadCount(read)).toBe(1);
    expect(visibleNotices(read, "unread").map(item => item.id)).toEqual(["external"]);
  });

  it("abre deep link interno e recusa destino externo", () => {
    expect(notificationDeepLink("/app/pastoral/aniversariantes/")).toBe("/app/pastoral/aniversariantes/");
    expect(notificationDeepLink("/app/secretaria/aniversariantes/")).toBe("/app/secretaria/aniversariantes/");
    expect(notificationDeepLink("/app/servir/aniversariantes/")).toBe("/app/servir/aniversariantes/");
    expect(notificationDeepLink("/app/servir/meu-espaco/#escala-a")).toBe("/app/servir/meu-espaco/#escala-a");
    expect(notificationDeepLink("/app/pastoral/despesas/?despesa=expense-1")).toBe("/app/pastoral/despesas/?despesa=expense-1");
    for (const href of ["https://example.test", "//example.test", "javascript:alert(1)", "/eventos/inscricao/?evento=culto", "mailto:pessoa@example.test"]) {
      expect(notificationDeepLink(href)).toBeNull();
    }
  });
});
