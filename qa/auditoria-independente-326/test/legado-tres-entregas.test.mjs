import assert from "node:assert/strict";
import test from "node:test";
import { contactExposureGap, cultsInMonth } from "../src/legado-tres-entregas.mjs";

test("dezembro de 2026 e janeiro de 2027 somam 27 cultos", () => {
  const cults = [...cultsInMonth("2026-12"), ...cultsInMonth("2027-01")];
  assert.equal(cults.length, 27);
  assert.equal(cults.length * 7, 189);
});

test("telefone normalizado no payload público é lacuna, não autorização", () => {
  const gap = contactExposureGap({ groups: [{ contactWhatsApp: "5561988883333" }] }, "(61) 98888-3333");
  assert.equal(gap.normalized, "5561988883333");
  assert.equal(gap.exposed, true);
  const hidden = contactExposureGap({ groups: [{ contactWhatsApp: null }] }, "(61) 98888-3333");
  assert.equal(hidden.exposed, false);
});
