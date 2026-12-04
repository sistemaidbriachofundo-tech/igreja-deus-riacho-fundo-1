/** Classificação que impede PASS sem a evidência pedida no comentário 7358197941. */

export function geocodeVerdict(points) {
  const list = Array.isArray(points) ? points : [];
  const house = list.filter(point => point?.kind === "address");
  const regional = list.filter(point => point?.kind === "administrative-region");
  return {
    realGeocode: house.length > 0,
    regionalCenter: regional.length > 0 && house.length === 0,
    housePoints: house.length,
    regionalPoints: regional.length,
  };
}

export function whatsappVerdict(urls) {
  const list = Array.isArray(urls) ? urls : [];
  const external = list.filter(url => /wa\.me|api\.whatsapp|web\.whatsapp|graph\.facebook/i.test(String(url)));
  return { executed: external.length > 0, external: external.length };
}

export function spreadsheetVerdict(relativePaths) {
  const found = (relativePaths ?? []).filter(file =>
    /worshipOrder\.ts$|ordem[-_ ]de[-_ ]culto\.(xlsx|xls|csv|ods)$|kairos.*worship/i.test(String(file)),
  );
  return { absent: found.length === 0, found };
}

export function publishedSessionVerdict() {
  return {
    status: "BLOCKED",
    motivo: "SEM_SESSAO_PUBLICADA",
    obtido: "Sessão publicada bloqueada. O ambiente local não abre o DEV autenticado e o SSO/MFA não foram desligados.",
  };
}
