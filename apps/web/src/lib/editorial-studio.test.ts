import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import LegacyEditorialPage from "../app/app/editorial/page";
import SiteManagementPage from "../app/app/site/page";
import { areaAllowed, shellAreasForRoles } from "./persona-navigation";

describe("Acesso ao editor do portal", () => {
  it("mantém os endereços antigos no mesmo editor", () => {
    expect(LegacyEditorialPage).toBe(SiteManagementPage);
  });

  it("oferece um editor do portal e uma área de eventos distinta conforme o perfil", () => {
    const admin = shellAreasForRoles(["PLATFORM_ADMIN"]);
    expect(admin.filter(area => area.label === "Mídia e conteúdo").map(area => area.href)).toEqual(["/app/site/"]);
    expect(admin.find(area => area.key === "eventos-gestao")?.href).toBe("/app/eventos-gestao/");
    for (const role of ["EDITOR_SITE", "PUBLICADOR_SITE"]) {
      expect(areaAllowed([role], "site")).toBe(true);
      expect(areaAllowed([role], "eventos-gestao")).toBe(false);
    }
    expect(areaAllowed(["MEMBRO"], "site")).toBe(false);
    expect(areaAllowed(["LIDER_MINISTERIO"], "eventos-gestao")).toBe(false);
    expect(shellAreasForRoles(["LIDER_MINISTERIO"]).some(area => area.key === "eventos-gestao")).toBe(false);
    const ministry = readFileSync(join(__dirname, "../components/ministry/MinistryExperience.tsx"), "utf8");
    expect(ministry).not.toContain("/app/eventos-gestao/");
    expect(ministry).toContain("Escala deste ministério no evento");
  });
});
