const STATUSES = new Set(["PASS", "FAIL", "BLOCKED", "NOT_RUN", "FORA_DE_ESCOPO"]);

export function caseRow(fields) {
  if (!STATUSES.has(fields.status)) throw new Error(`status inválido: ${fields.status}`);
  if (fields.status === "PASS") assertRealPass(fields);
  return {
    id: fields.id,
    persona: fields.persona,
    rota: fields.rota,
    funcao: fields.funcao,
    modulo: fields.modulo,
    severidade: fields.severidade,
    jornadaObrigatoria: Boolean(fields.jornadaObrigatoria),
    classe: fields.classe,
    esperado: fields.esperado,
    obtido: fields.obtido,
    status: fields.status,
    evidencia: fields.evidencia,
    etapaApiBanco: fields.etapaApiBanco,
    correcaoReteste: fields.correcaoReteste,
  };
}

function assertRealPass(fields) {
  const evidence = fields.evidencia ?? {};
  if (evidence.e2ePublicado === true) {
    throw new Error(`${fields.id} não pode virar PASS de E2E publicado nesta fase`);
  }
  if (evidence.tipo === "png" || evidence.tipo === "http") {
    throw new Error(`${fields.id} não pode passar por PNG ou HTTP`);
  }
  if (!evidence.detalhe) throw new Error(`${fields.id} passou sem detalhe`);
  if (evidence.tipo === "codigo" || evidence.tipo === "teste-do-runner") return;
  if (evidence.tipo === "local-isolado") {
    const checks = evidence.afirmacoes;
    if (!Array.isArray(checks) || checks.length < 2) {
      throw new Error(`${fields.id} passou sem afirmações funcionais`);
    }
    if (checks.some(item => !item || item.ok !== true || typeof item.nome !== "string" || !item.detalhe)) {
      throw new Error(`${fields.id} tem afirmação incompleta`);
    }
    if (checks.every(item => /^http\s*200$/i.test(item.nome))) {
      throw new Error(`${fields.id} não pode passar só com HTTP 200`);
    }
    if (evidence.persistencia !== true) {
      throw new Error(`${fields.id} precisa conferir a persistência ou a releitura`);
    }
    return;
  }
  throw new Error(`${fields.id} passou sem evidência de código, de teste ou de jornada local`);
}

export function summarize(cases, context) {
  const counts = { PASS: 0, FAIL: 0, BLOCKED: 0, NOT_RUN: 0, FORA_DE_ESCOPO: 0 };
  for (const item of cases) counts[item.status] += 1;
  const total = cases.length;
  const executed = counts.PASS + counts.FAIL;
  const openRequired = cases.filter(item =>
    item.jornadaObrigatoria && (item.severidade === "P0" || item.severidade === "P1")
    && item.status !== "PASS" && item.status !== "FORA_DE_ESCOPO",
  );
  return {
    contagens: counts,
    total,
    executados: executed,
    cobertura: total === 0 ? 0 : executed / total,
    aprovacaoDosExecutados: executed === 0 ? null : counts.PASS / executed,
    aceite: false,
    motivoAceite: [
      "Aceite não declarado.",
      context.localIsolado
        ? "A execução local isolada não substitui o DEV publicado nem o preview."
        : "O E2E do DEV publicado não foi executado.",
      openRequired.length ? `Há ${openRequired.length} jornadas obrigatórias P0/P1 sem PASS.` : "",
    ].filter(Boolean).join(" "),
    p0Abertos: openRequired.filter(item => item.severidade === "P0").map(item => item.id),
    p1Abertos: openRequired.filter(item => item.severidade === "P1").map(item => item.id),
    sha: context.sha,
    ambiente: context.ambiente,
    e2ePublicado: false,
  };
}

export function compareCases(baseCases, otherCases) {
  const other = new Map(otherCases.map(item => [item.id, item.status]));
  const mudou = [];
  for (const item of baseCases) {
    const status = other.get(item.id);
    if (status && status !== item.status) mudou.push({ id: item.id, de: item.status, para: status, persona: item.persona, funcao: item.funcao });
  }
  return mudou.sort((a, b) => a.id.localeCompare(b.id));
}
