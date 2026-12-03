/** Classificação que impede PASS sem a evidência pedida no comentário 7358197941. */

export function geocodeVerdict(points, report = undefined) {
  const list = Array.isArray(points) ? points : [];
  const synthetic = list.filter(point => point?.precision === "synthetic-address" || point?.artificial === true);
  const house = list.filter(point => point?.kind === "address" && point?.precision !== "synthetic-address" && point?.artificial !== true);
  const regional = list.filter(point => point?.kind === "administrative-region");
  const provider = report?.externalProvider ?? null;
  const adapter = report?.adapter ?? null;
  const realProvider = Boolean(provider) && provider !== "blocked"
    && adapter !== "local-synthetic" && adapter !== "noop";
  return {
    realGeocode: Boolean(report) && realProvider && house.length > 0 && synthetic.length === 0,
    artificialCoordinate: synthetic.length > 0 || adapter === "local-synthetic",
    regionalCenter: regional.length > 0 && house.length === 0,
    housePoints: house.length,
    regionalPoints: regional.length,
    syntheticPoints: synthetic.length,
    provider: provider ?? "ausente",
    adapter: adapter ?? "ausente",
  };
}

/** Texto com "exemplo" ou "qa" não prova fixture. Sem proveniência explícita, o ponto é artificial. */
export function fixtureAddressVerdict({ classifiedSynthetic, point, explicitFixture }) {
  return {
    misclassified: classifiedSynthetic === true && explicitFixture !== true,
    artificialPoint: Boolean(point),
    explicitFixture: explicitFixture === true,
  };
}

export function whatsappVerdict(urls) {
  const list = Array.isArray(urls) ? urls : [];
  const external = list.filter(url => /wa\.me|api\.whatsapp|web\.whatsapp|graph\.facebook/i.test(String(url)));
  return { executed: external.length > 0, external: external.length };
}

/** Sandbox e noop confirmam localmente. Nenhum dos dois é integração real de WhatsApp. */
export function whatsappIntegrationVerdict(receipt = {}) {
  const adapter = receipt.adapter === "sandbox" || receipt.adapter === "noop" ? receipt.adapter : "";
  const externalDelivery = receipt.externalDelivery === true;
  return {
    realIntegration: externalDelivery && adapter !== "sandbox" && adapter !== "noop" && adapter !== "",
    sandboxOnly: (adapter === "sandbox" || adapter === "noop") && !externalDelivery,
    externalDelivery,
    adapter: adapter || "ausente",
  };
}

/** Prefixo qa_birthday_ fora da lista fechada de fixtures é destinatário forjável. */
export function syntheticRecipientVerdict({ personId, accepted, fixtureIds }) {
  const id = String(personId ?? "");
  const known = Array.isArray(fixtureIds) && fixtureIds.includes(id);
  return {
    forgeable: id.startsWith("qa_birthday_") && accepted === true && !known,
    knownFixture: known,
  };
}

/** O pastor aniversariante recebe o aviso dos outros e não entra como assunto de si. */
export function twoBirthdayVerdict({ pastorId, otherId, secretaryId, recipientIds, pastorSubjects }) {
  const ids = Array.isArray(recipientIds) ? recipientIds : [];
  const subjects = Array.isArray(pastorSubjects) ? pastorSubjects : null;
  const listed = Boolean(pastorId) && ids.includes(pastorId);
  const onlyTheOther = subjects != null && subjects.includes(otherId) && !subjects.includes(pastorId);
  return {
    pastorReceivesOthers: subjects == null ? listed : listed && onlyTheOther,
    pastorNotOwnSubject: subjects == null ? true : Boolean(pastorId) && !subjects.includes(pastorId),
    otherCelebrantNotInOfficeList: Boolean(otherId) && !ids.includes(otherId),
    secretaryReceives: Boolean(secretaryId) && ids.includes(secretaryId),
  };
}

/**
 * WhatsApp real e geocódigo real sem prova ficam bloqueados.
 * Transmissão externa ou coordenada inventada reprova. Nenhum dos dois vira PASS.
 */
export function externalAbsenceVerdict({ transmitted = false, invented = false } = {}) {
  if (transmitted) return { status: "FAIL", motivo: "TRANSMISSAO_EXTERNA" };
  if (invented) return { status: "FAIL", motivo: "COORDENADA_INVENTADA" };
  return { status: "BLOCKED", motivo: "NAO_IMPLEMENTADO" };
}

/** POST/PATCH estrutural de trilha aberto à secretaria ultrapassa consulta, busca e inclusão. */
export function trackMutationVerdict(statuses) {
  const structural = ["postTrack", "postStage", "patchStage", "postMentor"];
  const opened = structural.filter(key => Number(statuses?.[key]) > 0 && Number(statuses[key]) < 300);
  return { overGranted: opened.length > 0, opened };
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
