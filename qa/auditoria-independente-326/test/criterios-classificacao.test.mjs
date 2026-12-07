import assert from "node:assert/strict";
import test from "node:test";
import {
  geocodeVerdict,
  publishedSessionVerdict,
  spreadsheetVerdict,
  whatsappVerdict,
} from "../src/criterios-classificacao.mjs";

test("centro regional não vira geocódigo real", () => {
  const verdict = geocodeVerdict([{ kind: "administrative-region", latitude: -15.89463, longitude: -48.00568 }]);
  assert.equal(verdict.realGeocode, false);
  assert.equal(verdict.regionalCenter, true);
  assert.equal(geocodeVerdict([{ kind: "address", latitude: -15.9, longitude: -48.01 }]).realGeocode, true);
});

test("WhatsApp não executado não conta como fluxo externo", () => {
  assert.equal(whatsappVerdict(["http://127.0.0.1:3001/reports/birthdays"]).executed, false);
  assert.equal(whatsappVerdict(["https://wa.me/5500000000000"]).executed, true);
});

test("planilha original ausente continua ausente", () => {
  const verdict = spreadsheetVerdict([
    "apps/api/src/service-orders/service-order-planning.domain.ts",
    "qa/consolidacao-20261202/quatro-frentes.md",
  ]);
  assert.equal(verdict.absent, true);
  assert.equal(spreadsheetVerdict(["vendor/worshipOrder.ts"]).absent, false);
});

test("sessão publicada permanece bloqueada", () => {
  const verdict = publishedSessionVerdict();
  assert.equal(verdict.status, "BLOCKED");
  assert.equal(verdict.motivo, "SEM_SESSAO_PUBLICADA");
  assert.match(verdict.obtido, /Sessão publicada bloqueada/);
});
