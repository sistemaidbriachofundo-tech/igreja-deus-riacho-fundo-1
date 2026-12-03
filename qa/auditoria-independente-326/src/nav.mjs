import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

export async function loadNavigation(productRoot) {
  const file = path.join(productRoot, "apps/web/src/lib/persona-navigation.ts");
  if (!fs.existsSync(file)) return { ok: false, error: "persona-navigation.ts ausente" };
  try {
    const loaded = await import(pathToFileURL(file).href);
    if (typeof loaded.shellAreasForRoles !== "function" || typeof loaded.landingForRoles !== "function") {
      return { ok: false, error: "funções de menu ausentes" };
    }
    return { ok: true, nav: loaded };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "falha ao importar o menu" };
  }
}

export function shellKeys(nav, roles, ministries = undefined, grants = undefined) {
  const areas = nav.shellAreasForRoles(roles);
  if (typeof nav.filterShellAreasByMinistries !== "function") {
    return areas.map(area => area.key);
  }
  return nav.filterShellAreasByMinistries(areas, ministries ?? null, grants).map(area => area.key);
}
