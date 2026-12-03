import assert from "node:assert/strict";
import test from "node:test";
import { externalCases } from "../src/externos.mjs";
import { INSCRICAO_COPY, INSCRICAO_ESPERADO, julgarInscricao } from "../src/inscricao.mjs";

function view(titleText) {
  return { agenda: true, title: true, titleText, loading: false, form: false, payment: false, ms: 80, excerpt: titleText, requests: 0 };
}

test("a expectativa sem slug pede estado útil e não um formulário", () => {
  assert.match(INSCRICAO_ESPERADO, /Voltar à agenda/);
  assert.match(INSCRICAO_ESPERADO, /não abre formulário/);
  assert.match(INSCRICAO_ESPERADO, /tempo esgotado/);
  assert.doesNotMatch(INSCRICAO_ESPERADO, /Carregando evento/);
});

test("carregando evento sem formulário continua falha", () => {
  const stuck = { agenda: true, title: false, titleText: "", loading: true, form: false, payment: false, ms: 40, excerpt: "Carregando evento", requests: 0 };
  const checks = julgarInscricao({
    missing: { 1440: stuck, 390: stuck },
    invalid: { 1440: view(INSCRICAO_COPY.invalidTitle), 390: view(INSCRICAO_COPY.invalidTitle) },
    timeout: { shown: true, retry: true, changed: true, form: false, payment: false, detail: "trocou" },
    valid: { event: true, guestLink: true, returned: true, confirmed: true, qr: true, payment: false, status: "CONFIRMED", paymentIntents: 0, rows: 1, detail: "ok" },
    mobileOk: true,
    mobileDetail: "dentro",
  });
  assert.equal(checks.find(item => item.nome.startsWith("em 1440px, sem slug")).ok, false);
});

test("os casos externos não usam PASS e separam a API publicada do SHA local", () => {
  const report = externalCases({
    meta: { status: 200, sourceSha: "de6280f01953501bbd595862d92ef710beaa403c", stage: "non-production" },
    preview: null,
    buildLog: "",
  });
  assert.equal(report.casos.some(item => item.status === "PASS"), false);
  assert.equal(report.casos.find(item => item.id === "EXT-API-QA-PUBLICADA").status, "OBSERVADO");
  assert.equal(report.casos.find(item => item.id === "EXT-DEV-AUTENTICADO").status, "BLOQUEADO");
  assert.equal(report.casos.find(item => item.id === "EXT-BUILD-404-LOCAL").status, "BLOQUEADO");
});

test("o estado corrigido passa nas duas larguras com releitura", () => {
  const checks = julgarInscricao({
    missing: { 1440: view(INSCRICAO_COPY.missingTitle), 390: view(INSCRICAO_COPY.missingTitle) },
    invalid: { 1440: view(INSCRICAO_COPY.invalidTitle), 390: view(INSCRICAO_COPY.invalidTitle) },
    timeout: { shown: true, retry: true, changed: true, form: false, payment: false, detail: "trocou" },
    valid: { event: true, guestLink: true, returned: true, confirmed: true, qr: true, payment: false, status: "CONFIRMED", paymentIntents: 0, rows: 1, detail: "ok" },
    mobileOk: true,
    mobileDetail: "dentro",
  });
  assert.equal(checks.every(item => item.ok), true);
  assert.ok(checks.length >= 2);
});
