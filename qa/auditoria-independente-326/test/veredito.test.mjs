import assert from "node:assert/strict";
import test from "node:test";
import { caseRow, summarize } from "../src/veredito.mjs";

const base = {
  id: "EX",
  persona: "MEMBRO",
  rota: "/app/",
  funcao: "exemplo",
  modulo: "teste",
  severidade: "P0",
  jornadaObrigatoria: true,
  classe: "rbac-fonte",
  esperado: "nega",
  obtido: "negou",
  etapaApiBanco: "fonte",
  correcaoReteste: "repetir",
};

test("recusa PASS sustentado por PNG ou por HTTP", () => {
  assert.throws(() => caseRow({ ...base, status: "PASS", evidencia: { tipo: "png", detalhe: "arquivo.png", e2ePublicado: false } }));
  assert.throws(() => caseRow({ ...base, status: "PASS", evidencia: { tipo: "http", detalhe: "200", e2ePublicado: false } }));
  assert.throws(() => caseRow({ ...base, status: "PASS", evidencia: { tipo: "codigo", detalhe: "ok", e2ePublicado: true } }));
});

test("aceita PASS só com evidência de código e nunca declara aceite", () => {
  const row = caseRow({ ...base, status: "PASS", evidencia: { tipo: "codigo", detalhe: "papel ausente", e2ePublicado: false } });
  assert.equal(row.status, "PASS");
  const summary = summarize([
    row,
    caseRow({ ...base, id: "E2E", status: "BLOCKED", jornadaObrigatoria: true, severidade: "P0", evidencia: { tipo: "bloqueio", motivo: "SEM_SESSAO_PUBLICADA", detalhe: "sem sessão", e2ePublicado: false } }),
  ], { sha: "abc", ambiente: "fonte" });
  assert.equal(summary.aceite, false);
  assert.deepEqual(summary.p0Abertos, ["E2E"]);
  assert.equal(summary.contagens.PASS, 1);
  assert.equal(summary.contagens.BLOCKED, 1);
  assert.ok(summary.cobertura < 1);
});
