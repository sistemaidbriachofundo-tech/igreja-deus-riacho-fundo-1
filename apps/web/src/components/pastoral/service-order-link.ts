/** Identificador opaco do link de leitura. Recusa caminho, espaço e valor curto. */
const ORDER_ID = /^[A-Za-z0-9_-]{8,80}$/;

export function cultoLinkTarget(search: string): string | null {
  const query = search.startsWith("?") ? search.slice(1) : search;
  const value = new URLSearchParams(query).get("culto")?.trim() ?? "";
  return ORDER_ID.test(value) ? value : null;
}
