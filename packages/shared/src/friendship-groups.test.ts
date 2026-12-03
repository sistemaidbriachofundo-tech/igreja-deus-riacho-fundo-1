import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  LEGACY_QA_FRIENDSHIP_SNAPSHOT,
  authorizedWhatsAppContact,
  projectPublicFriendshipGroup,
  safeGroupId,
} from "./friendship-groups";

const LEGACY_PHONE = /^[0-9]{10,15}$/;

/** O parser publicado exigia contato, horário e endereço. Sem o regex, o grupo sumia. */
function legacyPublishedParser(row: { meetsAtHint: string | null; meetingAddress: string | null; contactWhatsApp: string | null }) {
  return typeof row.meetsAtHint === "string" && typeof row.meetingAddress === "string"
    && typeof row.contactWhatsApp === "string" && LEGACY_PHONE.test(row.contactWhatsApp);
}

describe("grupos de amizade legados do DEV", () => {
  it("reproduz 6 grupos, 5 ocultos e 1 publicado sem telefone no regex antigo", () => {
    const published = LEGACY_QA_FRIENDSHIP_SNAPSHOT.filter(group => group.publicListed);
    assert.equal(LEGACY_QA_FRIENDSHIP_SNAPSHOT.length, 6);
    assert.equal(published.length, 1);
    assert.equal(published[0]?.name, "Grupo Centro");
    assert.equal(LEGACY_QA_FRIENDSHIP_SNAPSHOT.every(group => !LEGACY_PHONE.test(group.contactWhatsApp ?? "")), true);
    assert.equal(legacyPublishedParser(published[0]), false);
  });

  it("mantém o grupo publicado sem inventar contato e esconde o restante", () => {
    const visible = LEGACY_QA_FRIENDSHIP_SNAPSHOT.flatMap(group => {
      const projected = projectPublicFriendshipGroup(group);
      return projected ? [projected] : [];
    });
    assert.deepEqual(visible.map(group => group.name), ["Grupo Centro"]);
    assert.equal(visible[0]?.contactWhatsApp, "5561999990000");
    assert.equal(visible[0]?.approximateLabel, "Ponto aproximado · Riacho Fundo I");
    assert.equal(visible[0]?.meetsAtHint, "terça, 19h30");
    const payload = JSON.stringify(visible);
    assert.equal(payload.includes("casa"), false);
    assert.equal(payload.includes("QS 7"), false);
    assert.equal(payload.includes("Grupo Norte"), false);
    assert.equal(payload.includes("não informado"), false);
    assert.equal(payload.includes("meetingAddress"), false);
  });

  it("mostra grupo publicado sem telefone e não promove texto a número", () => {
    const published = LEGACY_QA_FRIENDSHIP_SNAPSHOT.find(group => group.publicListed);
    assert.ok(published);
    const withoutPhone = projectPublicFriendshipGroup({ ...published, contactWhatsApp: null });
    assert.equal(withoutPhone?.name, "Grupo Centro");
    assert.equal(withoutPhone?.contactWhatsApp, null);
    assert.equal(authorizedWhatsAppContact("não informado"), null);
    assert.equal(authorizedWhatsAppContact(""), null);
    assert.equal(authorizedWhatsAppContact("123"), null);
    assert.equal(authorizedWhatsAppContact("5561999990000"), "5561999990000");
    assert.equal(authorizedWhatsAppContact("(61) 99999-0000"), "5561999990000");
  });

  it("aceita só id de retorno do próprio grupo", () => {
    assert.equal(safeGroupId("qa-legado-6"), "qa-legado-6");
    assert.equal(safeGroupId("  qa-legado-6  "), "qa-legado-6");
    assert.equal(safeGroupId("../admin"), null);
    assert.equal(safeGroupId("https://example.test"), null);
    assert.equal(safeGroupId(""), null);
    assert.equal(safeGroupId(null), null);
  });
});
