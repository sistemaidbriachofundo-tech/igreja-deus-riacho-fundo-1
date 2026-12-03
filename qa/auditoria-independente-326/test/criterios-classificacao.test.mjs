import assert from "node:assert/strict";
import test from "node:test";
import {
  externalAbsenceVerdict,
  fixtureAddressVerdict,
  geocodeVerdict,
  publishedSessionVerdict,
  spreadsheetVerdict,
  syntheticRecipientVerdict,
  trackMutationVerdict,
  twoBirthdayVerdict,
  whatsappIntegrationVerdict,
  whatsappVerdict,
} from "../src/criterios-classificacao.mjs";

test("centro regional e coordenada artificial não viram geocódigo real", () => {
  const regional = geocodeVerdict([{ kind: "administrative-region", latitude: -15.89463, longitude: -48.00568 }]);
  assert.equal(regional.realGeocode, false);
  assert.equal(regional.regionalCenter, true);
  const bare = geocodeVerdict([{ kind: "address", latitude: -15.9, longitude: -48.01 }]);
  assert.equal(bare.realGeocode, false);
  assert.equal(bare.housePoints, 1);
  const hash = geocodeVerdict(
    [{ kind: "address", precision: "synthetic-address", artificial: true, latitude: -15.89398, longitude: -48.00607 }],
    { adapter: "local-synthetic", externalProvider: "blocked" },
  );
  assert.equal(hash.realGeocode, false);
  assert.equal(hash.artificialCoordinate, true);
  assert.equal(hash.housePoints, 0);
  const provider = geocodeVerdict(
    [{ kind: "address", latitude: -15.9, longitude: -48.01 }],
    { adapter: "nominatim", externalProvider: "nominatim" },
  );
  assert.equal(provider.realGeocode, true);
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

test("sandbox não é WhatsApp real e prefixo solto é forjável", () => {
  const sandbox = whatsappIntegrationVerdict({ adapter: "sandbox", externalDelivery: false });
  assert.equal(sandbox.realIntegration, false);
  assert.equal(sandbox.sandboxOnly, true);
  assert.equal(whatsappIntegrationVerdict({ adapter: "noop", externalDelivery: false }).realIntegration, false);
  const spoof = syntheticRecipientVerdict({
    personId: "qa_birthday_fora_da_fixture",
    accepted: true,
    fixtureIds: ["qa_birthday_ana", "qa_birthday_lucas", "qa_birthday_rita"],
  });
  assert.equal(spoof.forgeable, true);
  assert.equal(syntheticRecipientVerdict({
    personId: "qa_birthday_ana",
    accepted: true,
    fixtureIds: ["qa_birthday_ana"],
  }).forgeable, false);
});

test("dois aniversariantes no mesmo dia e mutação estrutural da trilha", () => {
  const day = twoBirthdayVerdict({
    pastorId: "pastor",
    otherId: "bruno",
    secretaryId: "ana",
    recipientIds: ["ana", "lider"],
  });
  assert.equal(day.pastorReceivesOthers, false);
  assert.equal(day.secretaryReceives, true);
  assert.equal(day.otherCelebrantNotInOfficeList, true);
  const fixed = twoBirthdayVerdict({
    pastorId: "pastor",
    otherId: "bruno",
    secretaryId: "ana",
    recipientIds: ["pastor", "ana", "lider"],
    pastorSubjects: ["bruno"],
  });
  assert.equal(fixed.pastorReceivesOthers, true);
  assert.equal(fixed.pastorNotOwnSubject, true);
  const self = twoBirthdayVerdict({
    pastorId: "pastor",
    otherId: "bruno",
    secretaryId: "ana",
    recipientIds: ["pastor", "ana"],
    pastorSubjects: ["pastor", "bruno"],
  });
  assert.equal(self.pastorReceivesOthers, false);
  assert.equal(self.pastorNotOwnSubject, false);
  assert.equal(trackMutationVerdict({ postTrack: 201, postStage: 201, patchStage: 200, postMentor: 403 }).overGranted, true);
  assert.deepEqual(trackMutationVerdict({ postTrack: 403, postStage: 403, patchStage: 403, postMentor: 403 }).opened, []);
  assert.equal(fixtureAddressVerdict({
    classifiedSynthetic: true,
    point: { latitude: -15.89 },
    explicitFixture: false,
  }).misclassified, true);
});

test("integração real ausente não vira PASS", () => {
  assert.deepEqual(externalAbsenceVerdict({}), { status: "BLOCKED", motivo: "NAO_IMPLEMENTADO" });
  assert.equal(externalAbsenceVerdict({ transmitted: true }).status, "FAIL");
  assert.equal(externalAbsenceVerdict({ invented: true }).motivo, "COORDENADA_INVENTADA");
  assert.equal(externalAbsenceVerdict({ transmitted: true, invented: true }).motivo, "TRANSMISSAO_EXTERNA");
});

test("sessão publicada permanece bloqueada", () => {
  const verdict = publishedSessionVerdict();
  assert.equal(verdict.status, "BLOCKED");
  assert.equal(verdict.motivo, "SEM_SESSAO_PUBLICADA");
  assert.match(verdict.obtido, /Sessão publicada bloqueada/);
});
