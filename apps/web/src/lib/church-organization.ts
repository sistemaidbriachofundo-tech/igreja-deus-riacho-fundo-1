import { apiGet, apiPost, apiPut, ApiRequestError, loadStoredToken } from "./api";

export const FUNCTION_CODES = ["service_order", "events", "connection"] as const;
export type FunctionCode = typeof FUNCTION_CODES[number];
export const PATTERN_CODES = ["LOUVOR", "ATMOSFERA", "ARTES", "GERAL"] as const;
export type PatternCode = typeof PATTERN_CODES[number];
export const CULTS = ["thursday_evening", "sunday_morning", "sunday_evening", "special_event"] as const;
export type Cult = typeof CULTS[number];
export const CULT_LABELS: Record<Cult, string> = {
  thursday_evening: "Quinta-feira à noite",
  sunday_morning: "Domingo de manhã",
  sunday_evening: "Domingo à noite",
  special_event: "Evento especial",
};
export const ROLE_LABELS: Record<string, string> = {
  PLATFORM_ADMIN: "Administração",
  SECRETARIA: "Secretaria",
  PASTOR: "Pastor",
  TESOURARIA: "Tesouraria",
  LIDER_MINISTERIO: "Liderança da congregação",
  EDITOR_SITE: "Edição do site",
  PUBLICADOR_SITE: "Publicação do site",
  MEMBRO: "Membros",
};

export type Person = { id: string; displayName: string; hasAccount?: boolean };
export type FunctionAccess = { label: string; description: string; enabled: boolean; roles: string[]; personIds: string[] };
export type RosterPattern = {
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
};
export type Classification = {
  kind: "MINISTRY" | "SYSTEM_FUNCTION";
  pattern: PatternCode;
  systemFunction: FunctionCode | null;
  weekBlock?: boolean | null;
  keepIndependent?: boolean;
};
export type OrganizationConfig = {
  functions: {
    service_order: FunctionAccess & {
      pastorCanDelegate: boolean; delegatesCanApprove: boolean; delegatesCanPublish: boolean;
      delegatesCanRevise: boolean; delegatesCanConfigure: boolean;
      maxItems: number; maxItemMinutes: number; floorWindowMinutes: number; preludeBeforeOfficial: boolean;
    };
    events: FunctionAccess & {
      defaultTicketPolicy: "REGISTRATION" | "PARTICIPANT";
      requireLocation: boolean; requireDescription: boolean; requireImage: boolean;
    };
    connection: FunctionAccess & {
      preserveLegacyAccess: boolean; allowSelfEnrollment: boolean; allowGuestSelfEnrollment: boolean;
      maxProgressNote: number; baptismWaiverModalities: string[]; trackName: string;
      stages: { code: string; title: string; description: string }[];
    };
  };
  patterns: Record<PatternCode, RosterPattern>;
  calendar: Record<Exclude<Cult, "special_event">, string>;
  ministries: Record<string, Classification>;
  modules: Record<string, { pattern: PatternCode | null; manual: boolean | null }>;
};
export type OrganizationOverview = {
  config: OrganizationConfig;
  revision: string | null;
  people: Person[];
  history: { id: string; createdAt: string; publishedByUserId: string | null }[];
  defaults: OrganizationConfig;
  suggestedModules: { name: string; parent: "louvor" | "artes" }[];
  ministries: {
    id: string; name: string; slug: string; archived: boolean; leader: Person | null;
    classification: Classification;
    representedBy: { moduleId: string; moduleName: string; ministryId: string; ministryName: string } | null;
    modules: { id: string; name: string; leaders: Person[]; memberCount: number }[];
  }[];
};
export type SystemFunctions = {
  service_order: { read: boolean; write: boolean; approve: boolean; publish: boolean; revise: boolean; configure: boolean; delegate: boolean };
  events: boolean;
  connection: boolean;
  labels: Record<FunctionCode, string>;
};
export type MyOrganizationAccess = {
  modules: { id: string; name: string; ministryId: string; ministryName: string; pattern: string; moduleOnly?: boolean }[];
  functions: SystemFunctions;
  eventsDefaultTicketPolicy?: "REGISTRATION" | "PARTICIPANT";
  serviceOrderLimits?: { maxItems: number; maxItemMinutes: number };
};
export type Position = { label: string; count: number; couple: boolean; qualification?: string; sector?: string | null; zone?: string | null; side?: string | null };
export type ModuleRules = {
  positions: Partial<Record<Cult, Position[]>>;
  qualifications: Record<string, string[]>;
  volunteerIds?: string[];
  couples: [string, string][];
  minIntervalDays: number;
  maxMonthlyAssignments: number;
  substituteInviteLimit: number;
  substituteInviteHours: number;
};
export type ModuleDetail = {
  id: string; name: string; ministry: { id: string; name: string };
  updatedAt: string; pattern: RosterPattern; patternCode: PatternCode;
  override: { pattern: PatternCode | null; manual: boolean | null };
  permissions: {
    admin: boolean; wholeMinistry: boolean; manageLeaders: boolean; manageTeam: boolean;
    prepareRoster: boolean; publishRoster: boolean; editRules: boolean;
  };
  leaders: Person[]; members: Person[]; rules: ModuleRules; month: string;
  rosters: {
    id: string; title: string; serviceAt: string; status: string;
    slots: { id: string; roleLabel: string; assignments: { id: string; personId: string; name: string; status: string }[] }[];
  }[];
};
export type RosterDecision = { slotId: string; personId: string | null; partnerPersonId?: string | null; locked?: boolean };
export type RosterPreview = {
  month: string; revision: string;
  rosters: {
    id: string; title: string; serviceAt: string; status: string; readOnly: boolean;
    positions: {
      slotId: string; roleLabel: string; requiresCouple: boolean; readOnly: boolean;
      personId: string | null; personName: string | null; partnerPersonId: string | null; partnerName: string | null;
      openVacancy: string | null;
      candidates: { personId: string; personName: string; partnerPersonId: string | null; partnerName: string | null }[];
    }[];
  }[];
};

export const ORGANIZATION_PATH = "/church-organization";
export const moduleHref = (id: string) => `/app/meus-modulos/?modulo=${encodeURIComponent(id)}`;

export function organizationRequest<T>(path = "", method: "GET" | "POST" | "PUT" = "GET", body?: unknown): Promise<T> {
  const token = loadStoredToken();
  if (!token) return Promise.reject(new Error("Sua sessão expirou. Entre novamente."));
  const url = ORGANIZATION_PATH + path;
  if (method === "POST") return apiPost<T>(url, token, body ?? {});
  if (method === "PUT") return apiPut<T>(url, token, body);
  return apiGet<T>(url, token, { fresh: true });
}

export function organizationError(error: unknown): string {
  if (error instanceof ApiRequestError && error.status === 401) return "Sua sessão expirou. Entre novamente.";
  if (error instanceof ApiRequestError) {
    try {
      const body = JSON.parse(error.message) as { message?: unknown };
      if (typeof body.message === "string" && body.message.trim()) return body.message;
      if (Array.isArray(body.message)) {
        const messages = body.message.filter((item): item is string => typeof item === "string");
        if (messages.length) return messages.join(" ");
      }
    } catch {
      // A API também pode responder com texto simples.
    }
  }
  if (error instanceof Error && error.message) return error.message;
  return "Não foi possível completar a operação. Tente novamente.";
}

export function toggleValue<T>(values: readonly T[], value: T, checked: boolean): T[] {
  return checked ? (values.includes(value) ? [...values] : [...values, value]) : values.filter(item => item !== value);
}

export function currentChurchMonth(date = new Date()): string {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit" }).format(date).slice(0, 7);
}

export function formatOrganizationDate(value: string): string {
  return new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }).format(new Date(value));
}

export function qualificationCode(value: string): string {
  const code = value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-");
  let start = 0;
  let end = code.length;
  while (start < end && code[start] === "-") start++;
  while (end > start && code[end - 1] === "-") end--;
  return code.slice(start, end).slice(0, 40);
}
