import { BadRequestException } from "@nestjs/common";
import { grantMatchesScope, louvorMinistrySlug } from "@idbrf/shared";
import type { AuthUser } from "../auth/types/auth-user";
import { CONNECTION_STAGES, CONNECTION_TRACK_NAME } from "../discipleship/connection-rules";

export type Scope = { organizationId: string; churchId: string };
export const FUNCTION_CODES = ["service_order", "events", "connection"] as const;
export type FunctionCode = typeof FUNCTION_CODES[number];
export const PATTERN_CODES = ["LOUVOR", "ATMOSFERA", "ARTES", "GERAL"] as const;
export type PatternCode = typeof PATTERN_CODES[number];
export const CULTS = ["thursday_evening", "sunday_morning", "sunday_evening", "special_event"] as const;
export type Cult = typeof CULTS[number];

export const ASSIGNABLE_ROLES = [
  "PLATFORM_ADMIN", "SECRETARIA", "PASTOR", "TESOURARIA",
  "LIDER_MINISTERIO", "EDITOR_SITE", "PUBLICADOR_SITE", "MEMBRO",
] as const;

export interface FunctionAccess {
  label: string;
  description: string;
  enabled: boolean;
  roles: string[];
  personIds: string[];
}

export interface RosterPattern {
  label: string;
  requiresQualification: boolean;
  weekBlock: boolean;
  minIntervalDays: number;
  maxMonthlyAssignments: number;
  overrideModuleLimits: boolean;
  survey: "ALWAYS" | "IF_RESPONSES" | "NEVER";
  familySameDayBlock: boolean;
  respectAvailability: boolean;
  manual: boolean;
  cultTypes: Cult[];
  moduleLeadersPrepare: boolean;
  moduleLeadersPublish: boolean;
  moduleLeadersManageTeam: boolean;
}

export interface MinistryClassification {
  kind: "MINISTRY" | "SYSTEM_FUNCTION";
  pattern: PatternCode;
  systemFunction: FunctionCode | null;
  weekBlock?: boolean | null;
  /** Quando verdadeiro, o cadastro continua ministério mesmo que exista um módulo com o mesmo nome. */
  keepIndependent?: boolean;
}

function pattern(code: PatternCode): RosterPattern {
  const louvor = code === "LOUVOR";
  const labels: Record<PatternCode, string> = {
    LOUVOR: "Louvor", ATMOSFERA: "Atmosfera", ARTES: "Artes", GERAL: "Geral",
  };
  return {
    label: labels[code],
    requiresQualification: louvor,
    weekBlock: louvor,
    minIntervalDays: 10,
    maxMonthlyAssignments: 3,
    overrideModuleLimits: false,
    survey: louvor ? "IF_RESPONSES" : "ALWAYS",
    familySameDayBlock: true,
    respectAvailability: true,
    manual: false,
    cultTypes: [...CULTS],
    moduleLeadersPrepare: true,
    moduleLeadersPublish: false,
    moduleLeadersManageTeam: true,
  };
}

export function defaultOrganizationConfig() {
  return {
    functions: {
      service_order: {
        label: "Ordem do Culto",
        description: "Preparação da liturgia sob responsabilidade do pastor.",
        enabled: true,
        roles: [] as string[],
        personIds: [] as string[],
        pastorCanDelegate: true,
        delegatesCanApprove: false,
        delegatesCanPublish: false,
        delegatesCanRevise: false,
        delegatesCanConfigure: false,
        maxItems: 40,
        maxItemMinutes: 180,
        floorWindowMinutes: 90,
        preludeBeforeOfficial: true,
      },
      events: {
        label: "Eventos e Logística",
        description: "Cadastro de eventos, inscrições, presença e logística.",
        enabled: true,
        roles: ["SECRETARIA", "PASTOR", "PLATFORM_ADMIN"] as string[],
        personIds: [] as string[],
        defaultTicketPolicy: "REGISTRATION" as "REGISTRATION" | "PARTICIPANT",
        requireLocation: false,
        requireDescription: false,
        requireImage: false,
      },
      connection: {
        label: "Equipe Conexão",
        description: "Acolhimento, acompanhamento e grupos de amizade.",
        enabled: true,
        roles: ["PASTOR", "PLATFORM_ADMIN", "SECRETARIA"] as string[],
        personIds: [] as string[],
        preserveLegacyAccess: true,
        allowSelfEnrollment: true,
        allowGuestSelfEnrollment: true,
        maxProgressNote: 280,
        baptismWaiverModalities: ["TRANSFERENCIA", "RECONCILIACAO", "ACLAMACAO"],
        trackName: CONNECTION_TRACK_NAME,
        stages: CONNECTION_STAGES.map(stage => ({ code: stage.code as string, title: stage.title as string, description: stage.description as string })),
      },
    },
    patterns: {
      LOUVOR: pattern("LOUVOR"),
      ATMOSFERA: pattern("ATMOSFERA"),
      ARTES: pattern("ARTES"),
      GERAL: pattern("GERAL"),
    },
    calendar: {
      thursday_evening: "20:00",
      sunday_morning: "10:00",
      sunday_evening: "19:00",
    },
    ministries: {} as Record<string, MinistryClassification>,
    modules: {} as Record<string, ModuleOverride>,
  };
}

export interface ModuleOverride {
  pattern: PatternCode | null;
  manual: boolean | null;
}

export type OrganizationConfig = ReturnType<typeof defaultOrganizationConfig>;

export function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new BadRequestException("Configuração inválida.");
  }
  return value as Record<string, unknown>;
}

function fail(path: string): never {
  throw new BadRequestException(`Valor inválido na configuração: ${path}.`);
}

const NUMBER_LIMITS: Record<string, [number, number]> = {
  minIntervalDays: [0, 60],
  maxMonthlyAssignments: [1, 31],
  maxItems: [1, 100],
  maxItemMinutes: [1, 360],
  floorWindowMinutes: [0, 360],
  maxProgressNote: [1, 2000],
};

function validateValue(value: unknown, fallback: unknown, path: string, key: string): unknown {
  if (value === undefined) return structuredClone(fallback);
  if (typeof fallback === "boolean") {
    if (typeof value !== "boolean") fail(path);
    return value;
  }
  if (typeof fallback === "number") {
    const [min, max] = NUMBER_LIMITS[key] ?? [0, 1000];
    if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) fail(path);
    return value;
  }
  if (typeof fallback === "string") {
    const max = key === "description" ? 1000 : 160;
    if (typeof value !== "string" || value.trim().length > max || (key !== "description" && !value.trim())) fail(path);
    return value.trim();
  }
  if (Array.isArray(fallback)) {
    if (!Array.isArray(value) || value.length > 500) fail(path);
    if (key === "stages") {
      const defaults = CONNECTION_STAGES;
      if (value.length !== defaults.length) fail(path);
      return defaults.map((stage, index) => {
        const row = object(value[index]);
        if (row.code !== stage.code) fail(path);
        return {
          code: stage.code as string,
          title: validateValue(row.title, stage.title, `${path}.${index}.title`, "title") as string,
          description: validateValue(row.description, stage.description, `${path}.${index}.description`, "description") as string,
        };
      });
    }
    const allowed: Record<string, readonly string[]> = {
      roles: ASSIGNABLE_ROLES,
      cultTypes: CULTS,
      baptismWaiverModalities: ["TRANSFERENCIA", "RECONCILIACAO", "ACLAMACAO"],
    };
    const result = value.map(item => {
      if (typeof item !== "string" || !item || item.length > 100) fail(path);
      if (allowed[key] && !allowed[key].includes(item)) fail(path);
      return item;
    });
    if (new Set(result).size !== result.length) fail(path);
    return result;
  }
  const source = object(value);
  const base = object(fallback);
  for (const field of Object.keys(source)) {
    if (!Object.prototype.hasOwnProperty.call(base, field)) fail(`${path}.${field}`);
  }
  return Object.fromEntries(Object.entries(base).map(([field, initial]) => [
    field, validateValue(source[field], initial, path ? `${path}.${field}` : field, field),
  ]));
}

export function parseOrganizationConfig(value: unknown): OrganizationConfig {
  const source = object(value);
  const defaults = defaultOrganizationConfig();
  const { ministries, modules, ...rest } = source;
  const { functions, patterns, calendar } = defaults;
  const base = { functions, patterns, calendar };
  const parsed = validateValue(rest, base, "", "") as Omit<OrganizationConfig, "ministries" | "modules">;

  for (const code of PATTERN_CODES) {
    if (!["ALWAYS", "IF_RESPONSES", "NEVER"].includes(parsed.patterns[code].survey)) fail(`patterns.${code}.survey`);
  }
  if (!["REGISTRATION", "PARTICIPANT"].includes(parsed.functions.events.defaultTicketPolicy)) fail("functions.events.defaultTicketPolicy");
  for (const [cult, time] of Object.entries(parsed.calendar)) {
    if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) fail(`calendar.${cult}`);
  }
  if (parsed.calendar.sunday_morning >= "12:00" || parsed.calendar.sunday_evening < "12:00") {
    throw new BadRequestException("O culto de domingo da manhã deve começar antes das 12h, e o da noite a partir das 12h.");
  }

  const ministryMap = object(ministries ?? {});
  const moduleMap = object(modules ?? {});
  if (Object.keys(ministryMap).length > 500 || Object.keys(moduleMap).length > 2000) fail("ministries");
  const ministryEntries = Object.entries(ministryMap).map(([id, raw]) => {
    const row = object(raw);
    if (!/^[a-zA-Z0-9_-]{1,100}$/.test(id)) fail("ministries");
    if (row.kind !== "MINISTRY" && row.kind !== "SYSTEM_FUNCTION") fail(`ministries.${id}.kind`);
    if (!PATTERN_CODES.includes(row.pattern as PatternCode)) fail(`ministries.${id}.pattern`);
    if (row.systemFunction !== null && !FUNCTION_CODES.includes(row.systemFunction as FunctionCode)) fail(`ministries.${id}.systemFunction`);
    if (row.kind === "SYSTEM_FUNCTION" && !row.systemFunction) fail(`ministries.${id}.systemFunction`);
    if (row.weekBlock !== undefined && row.weekBlock !== null && typeof row.weekBlock !== "boolean") fail(`ministries.${id}.weekBlock`);
    if (row.keepIndependent !== undefined && typeof row.keepIndependent !== "boolean") fail(`ministries.${id}.keepIndependent`);
    return [id, {
      kind: row.kind,
      pattern: row.pattern,
      systemFunction: row.kind === "SYSTEM_FUNCTION" ? row.systemFunction : null,
      ...(typeof row.weekBlock === "boolean" ? { weekBlock: row.weekBlock } : {}),
      ...(row.kind === "MINISTRY" && row.keepIndependent === true ? { keepIndependent: true } : {}),
    } as MinistryClassification] as const;
  });
  const moduleEntries = Object.entries(moduleMap).map(([id, raw]) => {
    const row = object(raw);
    if (!/^[a-zA-Z0-9_-]{1,100}$/.test(id)) fail("modules");
    if (row.pattern !== null && !PATTERN_CODES.includes(row.pattern as PatternCode)) fail(`modules.${id}.pattern`);
    if (row.manual !== null && typeof row.manual !== "boolean") fail(`modules.${id}.manual`);
    return [id, { pattern: row.pattern, manual: row.manual } as ModuleOverride] as const;
  });
  return { ...parsed, ministries: Object.fromEntries(ministryEntries), modules: Object.fromEntries(moduleEntries) };
}

export function normalizedName(value: string): string {
  return value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, " ").trim();
}

export function defaultSystemFunction(ministry: { name?: string | null; slug?: string | null }): FunctionCode | null {
  for (const raw of [ministry.slug, ministry.name]) {
    const name = normalizedName(raw ?? "").replace(/^(ministerio|equipe) (de |da |do )?/, "");
    if (["conexao"].includes(name)) return "connection";
    if (["eventos", "logistica", "eventos logistica", "eventos e logistica"].includes(name)) return "events";
    if (["oc", "ordem do culto", "ordem de culto"].includes(name)) return "service_order";
  }
  return null;
}

export function defaultPattern(slug: string): PatternCode {
  if (louvorMinistrySlug(slug)) return "LOUVOR";
  if (slug === "atmosfera") return "ATMOSFERA";
  if (/^artes?(?:-|$)/i.test(slug)) return "ARTES";
  return "GERAL";
}

export function classifyMinistry(
  config: OrganizationConfig,
  ministry: { id: string; name?: string | null; slug?: string | null },
): MinistryClassification {
  const saved = config.ministries[ministry.id];
  if (saved) return saved;
  const systemFunction = defaultSystemFunction(ministry);
  return {
    kind: systemFunction ? "SYSTEM_FUNCTION" : "MINISTRY",
    pattern: defaultPattern(ministry.slug ?? ""),
    systemFunction,
  };
}

export const ORGANIZATION_CONFIG_KEY = "organization.structure";

type ReadDb = {
  systemSettingRevision?: {
    findFirst: (args: never) => Promise<unknown>;
  };
};

export async function readOrganizationConfig(db: unknown, scope: Scope): Promise<{ config: OrganizationConfig; revision: string | null }> {
  const table = (db as ReadDb | null)?.systemSettingRevision;
  // Testes unitários antigos usam bancos simulados sem o catálogo de configurações.
  if (!table?.findFirst) return { config: defaultOrganizationConfig(), revision: null };
  const row = await table.findFirst({
    where: {
      catalogKey: ORGANIZATION_CONFIG_KEY,
      organizationId: scope.organizationId,
      churchId: scope.churchId,
      lifecycle: "PUBLISHED",
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  } as never) as { id: string; valueJson: unknown } | null;
  return row
    ? { config: parseOrganizationConfig(row.valueJson), revision: row.id }
    : { config: defaultOrganizationConfig(), revision: null };
}

export function sameChurch(actor: AuthUser, scope: Scope): boolean {
  return (!actor.organizationId || actor.organizationId === scope.organizationId) &&
    (!actor.churchId || actor.churchId === scope.churchId);
}

export function hasChurchRole(actor: AuthUser, scope: Scope, roles: readonly string[]): boolean {
  return sameChurch(actor, scope) && actor.grants.some(grant =>
    !grant.ministryId && grantMatchesScope(grant, { ...scope, roleCodes: [...roles] }));
}

/** Acesso adicional concedido a uma pessoa ou perfil, sem criar outro ministério. */
export function hasFunctionRole(config: OrganizationConfig, code: FunctionCode, actor: AuthUser, scope: Scope): boolean {
  const fn = config.functions[code];
  if (!fn.enabled || !sameChurch(actor, scope)) return false;
  return actor.grants.some(grant => {
    if (!fn.roles.includes(grant.roleCode)) return false;
    // Perfis de liderança vinculados a um ministério não concedem funções da congregação.
    if (grant.ministryId) return false;
    return grantMatchesScope(grant, { ...scope, roleCodes: [grant.roleCode] });
  });
}
