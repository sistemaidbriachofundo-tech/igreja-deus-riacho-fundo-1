import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  GROUP_PUBLIC_CONTACT_PURPOSE,
  LEGACY_QA_FRIENDSHIP_SNAPSHOT,
  authorizedWhatsAppContact,
  discloseGroupContact,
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
    assert.equal(visible[0]?.contactWhatsApp, null);
    assert.equal(visible[0]?.approximateLabel, "Ponto aproximado · Riacho Fundo I");
    assert.equal(visible[0]?.meetsAtHint, "terça, 19h30");
    const payload = JSON.stringify(visible);
    assert.equal(payload.includes("casa"), false);
    assert.equal(payload.includes("QS 7"), false);
    assert.equal(payload.includes("Grupo Norte"), false);
    assert.equal(payload.includes("não informado"), false);
    assert.equal(payload.includes("meetingAddress"), false);
    assert.equal(payload.includes("99999"), false);
    assert.equal(payload.includes("5561999990000"), false);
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
    assert.equal(projectPublicFriendshipGroup({ ...published, contactWhatsApp: "(61) 98888-3333" })?.contactWhatsApp, null);
    assert.equal(JSON.stringify(projectPublicFriendshipGroup({ ...published, contactWhatsApp: "(61) 98888-3333" }, "PUBLIC_DETAIL")).includes("98888"), false);
  });

  it("não publica número formatado sem prova, nem depois da revogação, nem com opt-in de outra finalidade", () => {
    const formatted = "(61) 98888-3333";
    const holder = { holderPersonId: "ldr-6", scope: "PUBLIC_PORTAL" as const };
    assert.equal(discloseGroupContact(formatted, null, holder), null);
    assert.equal(discloseGroupContact(formatted, {
      holderPersonId: "ldr-6", purpose: GROUP_PUBLIC_CONTACT_PURPOSE, scope: "PUBLIC_PORTAL", revokedAt: "2026-12-03T18:00:00.000Z",
    }, holder), null);
    assert.equal(discloseGroupContact(formatted, {
      holderPersonId: "ldr-6", purpose: "CMS_PUBLISH", scope: "PUBLIC_PORTAL",
    }, holder), null);
    assert.equal(discloseGroupContact(formatted, {
      holderPersonId: "outra-pessoa", purpose: GROUP_PUBLIC_CONTACT_PURPOSE, scope: "PUBLIC_PORTAL",
    }, holder), null);
    assert.equal(discloseGroupContact(formatted, {
      holderPersonId: "ldr-6", purpose: GROUP_PUBLIC_CONTACT_PURPOSE, scope: "AUTHENTICATED_CATALOG",
    }, holder), null);
    const released = discloseGroupContact(formatted, {
      holderPersonId: "ldr-6", purpose: GROUP_PUBLIC_CONTACT_PURPOSE, scope: "PUBLIC_PORTAL", revokedAt: null,
    }, holder);
    assert.equal(released, "5561988883333");
    assert.equal(projectPublicFriendshipGroup({
      id: "qa-legado-6", name: "Grupo Centro", publicListed: true, contactWhatsApp: formatted,
    })?.contactWhatsApp, null);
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
