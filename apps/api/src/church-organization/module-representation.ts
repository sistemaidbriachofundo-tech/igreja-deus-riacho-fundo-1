import { classifyMinistry, normalizedName, readOrganizationConfig, type OrganizationConfig, type Scope } from "./organization-config";

export type MinistryRef = {
  id: string;
  name: string;
  slug?: string | null;
  leaderPersonId?: string | null;
};

export type ModuleRef = {
  id: string;
  name: string;
  ministryId: string;
};

export type ModuleRepresentation = {
  moduleId: string;
  moduleName: string;
  ministryId: string;
  ministryName: string;
};

type RepresentationDb = {
  ministry?: {
    findMany: (args: unknown) => Promise<MinistryRef[]>;
  };
  ministryRosterModule?: {
    findMany: (args: unknown) => Promise<ModuleRef[]>;
  };
  systemSettingRevision?: {
    findFirst: (args: never) => Promise<unknown>;
  };
};

/** Nome usado para reconhecer o cadastro anterior de um módulo. */
export function hierarchyName(value: string | null | undefined): string {
  return normalizedName(value ?? "").replace(/^(ministerio|equipe) (de |da |do )?/, "");
}

function preferredModule(matches: ModuleRef[]): ModuleRef {
  let best = matches[0];
  for (const row of matches) {
    if (row.id < best.id) best = row;
  }
  return best;
}

/**
 * Um ministério deixa de aparecer como ministério quando outro ministério já tem
 * um módulo com o mesmo nome. A administração pode manter o cadastro independente.
 */
export function representedByModule(
  ministry: MinistryRef,
  ministries: readonly MinistryRef[],
  modules: readonly ModuleRef[],
  config: OrganizationConfig,
): ModuleRepresentation | null {
  const classification = classifyMinistry(config, ministry);
  if (classification.kind !== "MINISTRY" || classification.keepIndependent) return null;
  const key = hierarchyName(ministry.name) || hierarchyName(ministry.slug);
  if (!key) return null;
  const matches = modules.filter(module => module.ministryId !== ministry.id && hierarchyName(module.name) === key);
  if (!matches.length) return null;
  const module = preferredModule(matches);
  const parent = ministries.find(row => row.id === module.ministryId);
  if (!parent || classifyMinistry(config, parent).kind !== "MINISTRY") return null;
  return { moduleId: module.id, moduleName: module.name, ministryId: parent.id, ministryName: parent.name };
}

export function representedMinistries(
  ministries: readonly MinistryRef[],
  modules: readonly ModuleRef[],
  config: OrganizationConfig,
): Map<string, ModuleRepresentation> {
  const represented = new Map<string, ModuleRepresentation>();
  for (const ministry of ministries) {
    const match = representedByModule(ministry, ministries, modules, config);
    if (match) represented.set(ministry.id, match);
  }
  return represented;
}

export async function loadModuleRepresentation(
  db: unknown,
  scope: Scope,
  config?: OrganizationConfig,
): Promise<{
  ministries: MinistryRef[];
  modules: ModuleRef[];
  represented: Map<string, ModuleRepresentation>;
  config: OrganizationConfig;
}> {
  const prisma = db as RepresentationDb;
  const church = { organizationId: scope.organizationId, churchId: scope.churchId };
  const resolved = config ?? (await readOrganizationConfig(db, church)).config;
  const ministries = prisma.ministry?.findMany
    ? await prisma.ministry.findMany({
      where: church,
      select: { id: true, name: true, slug: true, leaderPersonId: true },
    })
    : [];
  const modules = prisma.ministryRosterModule?.findMany
    ? await prisma.ministryRosterModule.findMany({
      where: { ministry: church },
      select: { id: true, name: true, ministryId: true },
    })
    : [];
  return {
    ministries,
    modules,
    represented: representedMinistries(ministries, modules, resolved),
    config: resolved,
  };
}

/** Módulos cujo líder continua sendo o responsável do cadastro anterior, enquanto o módulo ainda não tem líder próprio. */
export function representedModuleIdsForLeader(
  personId: string | null | undefined,
  ministryId: string,
  ministries: readonly MinistryRef[],
  modules: readonly ModuleRef[],
  represented: Map<string, ModuleRepresentation>,
  moduleLeaderIds: ReadonlySet<string>,
): string[] {
  if (!personId) return [];
  const ids: string[] = [];
  for (const ministry of ministries) {
    if (ministry.leaderPersonId !== personId) continue;
    const match = represented.get(ministry.id);
    if (!match || match.ministryId !== ministryId || moduleLeaderIds.has(match.moduleId)) continue;
    if (!modules.some(module => module.id === match.moduleId)) continue;
    ids.push(match.moduleId);
  }
  return ids;
}
