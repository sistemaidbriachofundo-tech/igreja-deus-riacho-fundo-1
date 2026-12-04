import assert from "node:assert/strict";
import test from "node:test";
import { applyLocalResults } from "../src/aplicar-local.mjs";
import { caseRow } from "../src/veredito.mjs";
import { louvorSourceReady } from "../src/louvor-proximo.mjs";
import { sanitize } from "../src/http-local.mjs";

const base = {
  id: "E2E",
  persona: "TESOURARIA",
  rota: "/app/tesouraria/",
  funcao: "importar",
  modulo: "financeiro",
  severidade: "P0",
  jornadaObrigatoria: true,
  classe: "e2e-publicado",
  esperado: "persiste",
  obtido: "bloqueado",
  etapaApiBanco: "não executada",
  correcaoReteste: "repetir",
  evidencia: { tipo: "bloqueio", motivo: "SEM_SESSAO_PUBLICADA", detalhe: "sem sessão", e2ePublicado: false },
};

test("recusa PASS local sustentado só por HTTP ou sem releitura", () => {
  assert.throws(() => caseRow({
    ...base,
    status: "PASS",
    evidencia: { tipo: "local-isolado", detalhe: "ok", e2ePublicado: false, persistencia: true, afirmacoes: [{ nome: "HTTP 200", ok: true, detalhe: "200" }] },
  }));
  assert.throws(() => caseRow({
    ...base,
    status: "PASS",
    evidencia: {
      tipo: "local-isolado",
      detalhe: "gravou",
      e2ePublicado: false,
      persistencia: false,
      afirmacoes: [
        { nome: "gravou", ok: true, detalhe: "sim" },
        { nome: "releu", ok: true, detalhe: "sim" },
      ],
    },
  }));
});

test("aplica jornada local só sobre caso bloqueado e preserva falha de fonte", () => {
  const local = {
    status: "PASS",
    obtido: "releitura ok",
    etapaApiBanco: "postgres local",
    correcaoReteste: "repetir",
    evidencia: {
      tipo: "local-isolado",
      detalhe: "o lote duplicado voltou alreadyImported",
      e2ePublicado: false,
      persistencia: true,
      afirmacoes: [
        { nome: "importou", ok: true, detalhe: "alreadyImported false" },
        { nome: "repetiu", ok: true, detalhe: "alreadyImported true" },
      ],
    },
  };
  const sourceFail = caseRow({ ...base, id: "FONTE", status: "FAIL", obtido: "papel errado", evidencia: { tipo: "codigo", detalhe: "papel errado", e2ePublicado: false } });
  const [upgraded, kept] = applyLocalResults(
    [caseRow({ ...base, status: "BLOCKED" }), sourceFail],
    { E2E: local, FONTE: local },
  );
  assert.equal(upgraded.status, "PASS");
  assert.equal(kept.status, "FAIL");
  assert.equal(louvorSourceReady("/tmp/nao-existe"), false);
});

test("o texto publicado não carrega segredo nem token", () => {
  const cleaned = sanitize("bearer abc.def.ghi otpauth://totp/segredo senha=admin", ["admin"]);
  assert.equal(cleaned.includes("otpauth://"), false);
  assert.equal(cleaned.includes("bearer abc"), false);
  assert.equal(cleaned.includes("admin"), false);
});
