export type FeedFilter = "all" | "unread";

export function unreadCount(items: readonly { readAt: string | null }[]): number {
  return items.reduce((total, item) => total + (item.readAt ? 0 : 1), 0);
}

export function visibleNotices<T extends { readAt: string | null }>(items: readonly T[], filter: FeedFilter): T[] {
  return filter === "unread" ? items.filter(item => !item.readAt) : [...items];
}

export function markNoticesRead<T extends { id: string; readAt: string | null }>(
  items: readonly T[],
  ids: readonly string[],
  readAt: string,
): T[] {
  const selected = new Set(ids);
  return items.map(item => selected.has(item.id) && !item.readAt ? { ...item, readAt } : item);
}

/** Só o painel interno. Descarta link externo, protocolo ou destino de outra origem. */
export function notificationDeepLink(href: string): string | null {
  if (href !== "/app" && !href.startsWith("/app/")) return null;
  if (/[\s\\]/.test(href) || href.includes("://") || href.includes("@")) return null;
  return href;
}
