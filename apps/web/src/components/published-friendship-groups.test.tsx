import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { LEGACY_QA_FRIENDSHIP_SNAPSHOT } from "@idbrf/shared";
import { FriendshipGroupsView, parsePublishedGroups } from "./PublishedFriendshipGroups";
import { GroupRequests } from "./GroupRequests";

const LEGACY_PHONE = /^[0-9]{10,15}$/;

function legacyPortalParser(value: unknown): unknown[] {
  if (!value || typeof value !== "object" || !("groups" in value) || !Array.isArray(value.groups)) return [];
  return value.groups.flatMap((row: Record<string, unknown> | null) => {
    if (!row || typeof row.id !== "string" || typeof row.name !== "string" ||
      typeof row.meetsAtHint !== "string" || typeof row.meetingAddress !== "string" ||
      typeof row.contactWhatsApp !== "string" || !LEGACY_PHONE.test(row.contactWhatsApp)) return [];
    return [row];
  });
}

const rawLegacyPayload = {
  groups: LEGACY_QA_FRIENDSHIP_SNAPSHOT.filter(group => group.publicListed).map(group => ({
    id: group.id,
    name: group.name,
    meetsAtHint: group.meetsAtHint,
    meetingAddress: group.meetingAddress,
    photoUrl: null,
    contactWhatsApp: group.contactWhatsApp,
  })),
};

describe("grupos publicados com a massa legada do DEV", () => {
  it("some no parser antigo e permanece no parser novo, sem endereço", () => {
    expect(LEGACY_QA_FRIENDSHIP_SNAPSHOT).toHaveLength(6);
    expect(LEGACY_QA_FRIENDSHIP_SNAPSHOT.filter(group => group.publicListed)).toHaveLength(1);
    expect(LEGACY_QA_FRIENDSHIP_SNAPSHOT.every(group => !LEGACY_PHONE.test(group.contactWhatsApp ?? ""))).toBe(true);
    expect(legacyPortalParser(rawLegacyPayload)).toEqual([]);
    const parsed = parsePublishedGroups(rawLegacyPayload);
    expect(parsed?.map(group => group.name)).toEqual(["Grupo Centro"]);
    expect(parsed?.[0]?.contact).toBe("5561999990000");
    expect(parsed?.[0]?.approximate).toBe("Ponto aproximado · Riacho Fundo I");
    const html = renderToStaticMarkup(<FriendshipGroupsView view={{ status: "ready", groups: parsed ?? [] }} />);
    expect(html).toContain("Grupo Centro");
    expect(html).toContain("Pedir para participar");
    expect(html).toContain('href="/login?grupo=qa-legado-6"');
    expect(html).toContain("https://wa.me/5561999990000");
    expect(html).toContain("Ponto aproximado · Riacho Fundo I");
    expect(html).not.toContain("casa 4");
    expect(html).not.toContain("QS 7");
    expect(html).not.toContain("Grupo Norte");
  });

  it("mostra grupo publicado sem telefone e esconde o não publicado", () => {
    const published = LEGACY_QA_FRIENDSHIP_SNAPSHOT.find(group => group.publicListed);
    const payload = { groups: [
      { ...published, contactWhatsApp: null, id: "qa-sem-telefone", name: "Grupo Sem Telefone" },
      { ...LEGACY_QA_FRIENDSHIP_SNAPSHOT[0], contactWhatsApp: "5561988887777" },
      { id: "qa-texto", name: "Grupo Texto", publicListed: true, meetsAtHint: "sexta", meetingAddress: "Guará I", contactWhatsApp: "não informado" },
    ] };
    const parsed = parsePublishedGroups(payload);
    expect(parsed?.map(group => group.name)).toEqual(["Grupo Sem Telefone", "Grupo Texto"]);
    expect(parsed?.every(group => group.contact === null)).toBe(true);
    const html = renderToStaticMarkup(<FriendshipGroupsView view={{ status: "ready", groups: parsed ?? [] }} />);
    expect(html).toContain("Grupo Sem Telefone");
    expect(html).toContain("Pedir para participar");
    expect(html).not.toContain("wa.me");
    expect(html).not.toContain("não informado");
    expect(html).not.toContain("Grupo Norte");
    expect(html).not.toContain("casa 10");
  });

  it("mantém a seção visível quando a lista falha ou vem vazia", () => {
    const empty = renderToStaticMarkup(<FriendshipGroupsView view={{ status: "ready", groups: [] }} />);
    const failed = renderToStaticMarkup(<FriendshipGroupsView view={{ status: "unavailable" }} />);
    expect(empty).toContain("Grupos de Amizade");
    expect(empty).toContain("Nenhum grupo publicado no momento.");
    expect(empty).toContain("Encontrar um grupo");
    expect(failed).toContain("Não foi possível carregar os grupos publicados agora.");
    expect(failed).toContain('href="/login"');
    expect(failed).toContain('id="grupos-de-amizade"');
  });

  it("deixa membro, convidado e administração com a seção e o atalho", () => {
    const root = join(__dirname, "..");
    const read = (path: string) => readFileSync(join(root, path), "utf8");
    const member = renderToStaticMarkup(<GroupRequests token="token-de-teste" />);
    expect(member).toContain("Grupos de Amizade");
    expect(member).toContain('id="grupos-de-amizade"');
    expect(read("app/app/convidado/page.tsx")).toContain("<GroupRequests");
    expect(read("app/app/page.tsx")).toContain("<PersonaHome");
    expect(read("components/PersonaHome.tsx")).toContain("<GroupRequests");
    expect(read("lib/persona-navigation.ts")).toContain('href: "/app/#grupos-de-amizade"');
    expect(read("lib/persona-navigation.ts")).toContain('href: "/app/convidado/#grupos-de-amizade"');
    expect(read("components/ConnectionDesk.tsx")).toContain('name="publicListed"');
    expect(read("components/ConnectionDesk.tsx")).toContain("região aproximada");
  });
});
