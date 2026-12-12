/**
 * Decide se um deployment pode substituir o alias de HML.
 * mfaBlocking diferente de true impede a promoção, mesmo com HTTP 200 e banco ok.
 * Não altera produção e não imprime segredo.
 */
export function assessReady(status, body, options = {}) {
  const commit = typeof body?.commit === "string" ? body.commit : null;
  const database = body?.database ?? null;
  const authState = body?.authState ?? null;
  const mfaBlocking = body?.mfaBlocking === true;
  const prefix = options.commitPrefix ?? "";
  const commitOk = prefix.length === 0 || (commit?.startsWith(prefix) ?? false);
  const ready = status === 200
    && body?.status === "ready"
    && database === "ok"
    && authState === "prisma"
    && mfaBlocking
    && commitOk;
  return {
    promotable: ready,
    httpStatus: status,
    database,
    authState,
    mfaBlocking: body?.mfaBlocking ?? null,
    commit,
  };
}
