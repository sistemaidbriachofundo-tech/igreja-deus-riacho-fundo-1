import { caseRow } from "./veredito.mjs";

export function applyLocalResults(cases, results) {
  return cases.map(item => {
    const local = results[item.id];
    if (!local || item.status === "PASS" || item.status === "FAIL") return item;
    return caseRow({
      ...item,
      status: local.status,
      obtido: local.obtido,
      etapaApiBanco: local.etapaApiBanco ?? item.etapaApiBanco,
      correcaoReteste: local.correcaoReteste ?? item.correcaoReteste,
      classe: local.classe ?? item.classe,
      evidencia: local.evidencia,
    });
  });
}
