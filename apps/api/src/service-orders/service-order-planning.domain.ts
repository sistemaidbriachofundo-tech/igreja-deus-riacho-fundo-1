import { BadRequestException } from "@nestjs/common";

export type BlessingChoice = "LEADERSHIP" | "PREACHER" | "DESIGNATED";
/** Tags de participação na OC; nunca concedem permissões de usuário (RBAC). */
export const OC_TEAM_ROLES = ["pastor", "director", "preacher", "praise", "welcome", "media", "generosity", "prayer", "instrumental"] as const;
export type OcTeamRole = (typeof OC_TEAM_ROLES)[number];
export type OcTeamMember = { personId: string; roles: OcTeamRole[] };
const isOcTeamRole = (value: unknown): value is OcTeamRole =>
  typeof value === "string" && (OC_TEAM_ROLES as readonly string[]).includes(value);
export function validateOcTeamRoles(value: unknown): OcTeamRole[] {
  if (!Array.isArray(value) || value.length > OC_TEAM_ROLES.length ||
    !value.every(isOcTeamRole) || new Set(value).size !== value.length) {
    throw new BadRequestException("Escolha funções válidas e sem repetição para a Ordem do Culto.");
  }
  return value as OcTeamRole[];
}
function readTeamMembers(value: unknown): OcTeamMember[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 500) throw new BadRequestException("Equipe da OC excedeu o limite.");
  const members = value.map((row: unknown) => {
    if (!row || typeof row !== "object" || Array.isArray(row)) throw new BadRequestException("Integrante inválido.");
    const item = row as Record<string, unknown>;
    if (typeof item.personId !== "string" || !/^[a-zA-Z0-9_-]{1,80}$/.test(item.personId))
      throw new BadRequestException("Vínculo de integrante inválido.");
    const roles = validateOcTeamRoles(item.roles);
    if (!roles.length) throw new BadRequestException("Integrante precisa ter ao menos uma função.");
    return { personId: item.personId, roles };
  });
  if (new Set(members.map(x => x.personId)).size !== members.length) throw new BadRequestException("Integrante repetido na OC.");
  return members;
}
export type CultWindow = { weekday: number; time: string; title: string };
export type ServiceException = { serviceAt: string; kind: "SKIP" | "SPECIAL"; note: string; title?: string };
export type ServiceOrderRules = {
  services: CultWindow[];
  minIntervalDays: number;
  maxMonthlyAssignments: number;
  avoidDoubleDirectorPreacher: boolean;
  respectAvailability: boolean;
  requireConfirmedRoster: boolean;
  blessing: BlessingChoice;
  exceptions: ServiceException[];
  teamMembers?: OcTeamMember[];
};
export type SuggestedMoment = { title: string; minutes: number; responsible: string | null; responsiblePersonId: string | null; microphone?: string | null; equipment?: string | null; notes?: string | null };

/** Microfones sugeridos pela liturgia original de Riacho. São equipamentos, não pessoas. */
export const RIACHO_MICROPHONES = {
  preacher: "Pregador handheld",
  director: "Diretor handheld",
  minister: "Ministro headset",
  notices: "Avisos/Generosidade handheld",
} as const;

export const SUPPORT_TEAM_LABELS = {
  midia: "Mídia",
  backstage: "Backstage",
  intercessao: "Intercessão",
  ofertas: "Ofertas",
  conexao: "Conexão",
  cerimonial: "Cerimonial",
  recepcao: "Recepção",
  estacionamento: "Estacionamento",
  outro: "Outros postos da escala",
} as const;
export type SupportTeam = keyof typeof SUPPORT_TEAM_LABELS;
export type FloorSource = {
  locationName?: string | null;
  title?: string | null;
  ministry?: { name?: string | null } | null;
  module?: { name?: string | null } | null;
  slots: Array<{
    roleLabel?: string | null;
    sector?: string | null;
    zone?: string | null;
    side?: string | null;
    assignments?: Array<{ status?: string | null; person?: { displayName?: string | null } | null }>;
  }>;
};
export type FloorPost = {
  team: SupportTeam;
  teamLabel: string;
  zone: string | null;
  sector: string | null;
  position: string;
  location: string | null;
  name: string;
  status: "CONFIRMED" | "PENDING" | "DECLINED" | "VAGO";
};
export type Candidate = { personId: string; displayName: string; roleLabel: string; rosterId: string; status: "PENDING" | "CONFIRMED" };
export type ServingHistory = { personId: string; serviceAt: string; role: string };

export const RF1_SERVICE_ORDER_DEFAULTS: ServiceOrderRules = {
  services: [
    { weekday: 0, time: "10:00", title: "Culto de Domingo — manhã" },
    { weekday: 0, time: "19:00", title: "Culto de Domingo — noite" },
    { weekday: 4, time: "20:00", title: "Culto da Família" },
  ],
  minIntervalDays: 14,
  maxMonthlyAssignments: 2,
  avoidDoubleDirectorPreacher: true,
  respectAvailability: true,
  requireConfirmedRoster: true,
  blessing: "LEADERSHIP",
  exceptions: [],
  teamMembers: [],
};

export function parseOrderRules(value: unknown): ServiceOrderRules {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new BadRequestException("Configuração de OC inválida.");
  const v = value as Record<string, unknown>;
  const bool = (key: keyof ServiceOrderRules) => {
    if (typeof v[key] !== "boolean") throw new BadRequestException("Regra " + key + " precisa ser verdadeira ou falsa.");
    return v[key] as boolean;
  };
  const int = (key: "minIntervalDays" | "maxMonthlyAssignments", min: number, max: number) => {
    const n = v[key];
    if (typeof n !== "number" || !Number.isInteger(n) || n < min || n > max) throw new BadRequestException("Regra " + key + " fora do limite.");
    return n;
  };
  if (!Array.isArray(v.services) || v.services.length < 1 || v.services.length > 15) {
    throw new BadRequestException("Cadastre de 1 a 15 horários regulares.");
  }
  const services = v.services.map((x: unknown) => {
    if (!x || typeof x !== "object" || Array.isArray(x)) throw new BadRequestException("Horário inválido.");
    const item = x as Record<string, unknown>;
    if (!Number.isInteger(item.weekday) || Number(item.weekday) < 0 || Number(item.weekday) > 6 ||
        typeof item.time !== "string" || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(item.time) ||
        typeof item.title !== "string" || !item.title.trim() || item.title.length > 90) {
      throw new BadRequestException("Dia, horário ou título de culto inválido.");
    }
    return { weekday: Number(item.weekday), time: item.time, title: item.title.trim() };
  });
  if (new Set(services.map(x => x.weekday + "|" + x.time)).size !== services.length) {
    throw new BadRequestException("O mesmo dia e horário foi informado duas vezes.");
  }
  if (!["LEADERSHIP","PREACHER","DESIGNATED"].includes(String(v.blessing))) {
    throw new BadRequestException("Selecione como será definida a bênção apostólica.");
  }
  const exceptions = readExceptions(v.exceptions);
  return {
    services,
    minIntervalDays: int("minIntervalDays", 0, 90),
    maxMonthlyAssignments: int("maxMonthlyAssignments", 1, 15),
    avoidDoubleDirectorPreacher: bool("avoidDoubleDirectorPreacher"),
    respectAvailability: bool("respectAvailability"),
    requireConfirmedRoster: bool("requireConfirmedRoster"),
    blessing: v.blessing as BlessingChoice,
    exceptions,
    teamMembers: readTeamMembers(v.teamMembers),
  };
}

function readExceptions(value: unknown): ServiceException[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 40) throw new BadRequestException("As exceções precisam ser uma lista de até 40 cultos.");
  return value.map((row) => {
    if (!row || typeof row !== "object" || Array.isArray(row)) throw new BadRequestException("Exceção de culto inválida.");
    const item = row as Record<string, unknown>;
    const serviceAt = typeof item.serviceAt === "string" ? item.serviceAt.trim() : "";
    const note = typeof item.note === "string" ? item.note.trim() : "";
    const title = typeof item.title === "string" ? item.title.trim() : "";
    if (!/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d{3})?Z)?)?$/.test(serviceAt) || !note || note.length > 280 || (item.kind !== "SKIP" && item.kind !== "SPECIAL")) {
      throw new BadRequestException("Cada exceção precisa de data, tipo e observação.");
    }
    if (/^(bispo|bispa|pastor|pastora)\s+\S+/i.test(note) || /^(bispo|bispa|pastor|pastora)\s+\S+/i.test(title)) {
      throw new BadRequestException("A exceção não fixa nome de bispo ou pastor.");
    }
    return { serviceAt, kind: item.kind, note, ...(title ? { title } : {}) };
  });
}

const TZ = "America/Sao_Paulo";
const fmt = new Intl.DateTimeFormat("en-US", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
function localFields(instant: number) {
  const p = Object.fromEntries(fmt.formatToParts(new Date(instant)).map(x => [x.type, x.value]));
  return { year: Number(p.year), month: Number(p.month), day: Number(p.day), hour: Number(p.hour), minute: Number(p.minute) };
}
/** Conversão pelo calendário civil IANA; não fixa UTC-3 ou depende do timezone do servidor. */
export function brasiliaInstant(year: number, month: number, day: number, time: string): string {
  const [hour, minute] = time.split(":").map(Number);
  const target = Date.UTC(year, month - 1, day, hour, minute);
  let instant = target;
  for (let i = 0; i < 4; i++) {
    const p = localFields(instant);
    const represented = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
    instant += target - represented;
  }
  const check = localFields(instant);
  if (check.year !== year || check.month !== month || check.day !== day || check.hour !== hour || check.minute !== minute) {
    throw new BadRequestException("Horário local ambíguo ou inexistente; corrija a configuração do culto.");
  }
  return new Date(instant).toISOString();
}

export function monthServiceDates(year: number, month: number, rules: ServiceOrderRules) {
  if (!Number.isInteger(year) || year < 2025 || year > 2035 || !Number.isInteger(month) || month < 1 || month > 12) {
    throw new BadRequestException("Ano ou mês inválido para gerar a Ordem de Culto.");
  }
  const n = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const rows: Array<{ serviceAt: string; title: string }> = [];
  for (let day = 1; day <= n; day++) {
    const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
    for (const service of rules.services.filter(x => x.weekday === weekday)) {
      rows.push({ serviceAt: brasiliaInstant(year, month, day, service.time), title: service.title });
    }
  }
  return rows.sort((a,b)=>a.serviceAt.localeCompare(b.serviceAt));
}

export function localDateKey(serviceAt: string) {
  const parts = localFields(Date.parse(serviceAt));
  return `${parts.year}-${String(parts.month).padStart(2, "0")}-${String(parts.day).padStart(2, "0")}`;
}

export function exceptionFor(rules: ServiceOrderRules, serviceAt: string) {
  const date = localDateKey(serviceAt);
  const parts = localFields(Date.parse(serviceAt));
  const clock = `${date}T${String(parts.hour).padStart(2, "0")}:${String(parts.minute).padStart(2, "0")}`;
  return rules.exceptions.find((item) => item.serviceAt === serviceAt || item.serviceAt === date || item.serviceAt === clock) ?? null;
}

export function localDayGap(first: string, second: string): number {
  const dateKey = (s: string) => {
    const p = localFields(Date.parse(s));
    return Date.UTC(p.year, p.month - 1, p.day);
  };
  return Math.abs((dateKey(first) - dateKey(second)) / 86400000);
}

function rankHash(input: string) {
  let state = 2166136261;
  for (const char of input) state = Math.imul(state ^ char.charCodeAt(0), 16777619);
  return state >>> 0;
}
export type RoleKey = "director" | "preacher" | "praise" | "welcome" | "media" | "generosity" | "prayer" | "instrumental";
const ROLE_REGEX: Record<RoleKey, RegExp> = {
  director: /dire(?:ç|c|t|g)|dirig|conduzir/i,
  preacher: /prega|pastor|bispo|palavra/i,
  praise: /louvor|adora|ministro.*música|música/i,
  welcome: /acolh|recep|conexão|boas.vindas/i,
  media: /mídia|midia|vídeo|video|news|projeção|som/i,
  generosity: /generosidade|oferta|coleta/i,
  prayer: /oração|oracao|bênção|bencao|intercessão/i,
  instrumental: /instrumental|backstage/i,
};
/**
 * Apenas candidatos efetivamente presentes nas escalas do culto; históricos identificados por pessoa.
 * Ordem de desempate varia com a data, evitando privilégio permanente ao menor ID.
 */
export function chooseRoleCandidate(
  role: RoleKey,
  serviceAt: string,
  candidates: readonly Candidate[],
  history: readonly ServingHistory[],
  chosen: ReadonlySet<string>,
  rules: ServiceOrderRules,
  isEligible: (personId: string, serviceAt: string, rosterId: string) => boolean,
): Candidate | null {
  const local = localFields(Date.parse(serviceAt));
  const monthKey = String(local.year) + "-" + String(local.month).padStart(2, "0");
  const matches = candidates.filter(row => ROLE_REGEX[role].test(row.roleLabel) &&
    (!rules.requireConfirmedRoster || row.status === "CONFIRMED") &&
    isEligible(row.personId, serviceAt, row.rosterId) &&
    !(rules.avoidDoubleDirectorPreacher && (role === "director" || role === "preacher") && chosen.has(row.personId)));
  const unique = [...new Map(matches.map(c => [c.personId,c])).values()];
  const ranked = unique.map(row => {
    const uses = history.filter(h => h.personId === row.personId && Date.parse(h.serviceAt) < Date.parse(serviceAt));
    const monthly = uses.filter(h => {
      const p = localFields(Date.parse(h.serviceAt));
      return String(p.year) + "-" + String(p.month).padStart(2, "0") === monthKey;
    });
    const last = uses.reduce((x,h)=>Math.max(x,Date.parse(h.serviceAt)),0);
    return { row, uses: uses.length, monthly: monthly.length, last };
  }).filter(x => x.monthly < rules.maxMonthlyAssignments &&
    (!x.last || localDayGap(new Date(x.last).toISOString(), serviceAt) >= rules.minIntervalDays));
  ranked.sort((a,b)=>(Number(b.row.status === "CONFIRMED")-Number(a.row.status === "CONFIRMED")) ||
    a.uses-b.uses || a.last-b.last ||
    rankHash(a.row.personId+"|"+serviceAt)-rankHash(b.row.personId+"|"+serviceAt));
  return ranked[0]?.row ?? null;
}

const CONTACT = /(?:https?:\/\/(?:wa\.me|api\.whatsapp\.com|chat\.whatsapp\.com)\/\S+)|(?:\bwhats?app\b[\s:.-]*\+?\d[\d\s().-]{7,}\d)|(?:\+\d{1,3}[\s.-]?)?(?:\(?\d{2}\)?[\s.-]?)?\d{4,5}[\s.-]\d{4}/gi;

/** Texto de PDF e leitura: nome e orientação permanecem; telefone e WhatsApp saem. */
export function sanitizePublicLiturgyText(value: string): string {
  return value.replace(CONTACT, "[contato oculto]").replace(/\bwhats?app\b/gi, "").replace(/\s{2,}/g, " ").trim();
}

function cleanLabel(value: string | null | undefined, max = 120): string | null {
  const text = sanitizePublicLiturgyText(typeof value === "string" ? value : "");
  return text ? text.slice(0, max) : null;
}

/** Domingo de manhã oficial é 10h. Só nesse culto o prelúdio começa às 09h50. */
export function liturgySchedule(serviceAt: string, items: ReadonlyArray<{ title: string; minutes?: number | null }>) {
  const officialAt = new Date(serviceAt).toISOString();
  const first = items[0];
  const prelude = first && /prel[uú]dio/i.test(first.title) ? Math.max(0, Number(first.minutes) || 0) : 0;
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: TZ, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(officialAt));
  const clock = Object.fromEntries(parts.map(part => [part.type, part.value]));
  const sundayMorning = clock.weekday === "Sun" && clock.hour === "10" && clock.minute === "00";
  const liturgyStartsAt = sundayMorning && prelude > 0
    ? new Date(Date.parse(officialAt) - prelude * 60_000).toISOString()
    : officialAt;
  return { officialAt, liturgyStartsAt, preludeBeforeOfficial: liturgyStartsAt !== officialAt };
}

export function supportTeamFor(text: string): SupportTeam {
  const value = text.normalize("NFC").toLocaleLowerCase("pt-BR");
  if (/intercess/.test(value)) return "intercessao";
  if (/m[ií]dia|v[ií]deo|proje|transmiss|cabine|\bnews\b|\bsom\b/.test(value)) return "midia";
  if (/backstage|bastidor/.test(value)) return "backstage";
  if (/oferta|maquininha|diacon|generosidade|coleta/.test(value)) return "ofertas";
  if (/conex/.test(value)) return "conexao";
  if (/cerim[oô]n/.test(value)) return "cerimonial";
  if (/recep|acolh|porta|boas/.test(value)) return "recepcao";
  if (/estacion/.test(value)) return "estacionamento";
  return "outro";
}

function assignmentStatus(status: string | null | undefined): FloorPost["status"] {
  if (status === "CONFIRMED" || status === "PENDING" || status === "DECLINED") return status;
  return "VAGO";
}

/** Mapa da escala publicada: zona, setor, posição, local, nome e status. Sem contato. */
export function buildOperationalFloor(rosters: readonly FloorSource[]): FloorPost[] {
  const posts: FloorPost[] = [];
  for (const roster of rosters) {
    const location = cleanLabel(roster.locationName, 120);
    const context = [roster.module?.name, roster.ministry?.name, roster.title].filter(Boolean).join(" ");
    for (const slot of roster.slots) {
      const position = cleanLabel(slot.roleLabel, 80) ?? "Posição";
      const team = supportTeamFor(`${position} ${context} ${slot.zone ?? ""} ${slot.sector ?? ""}`);
      const base = {
        team, teamLabel: SUPPORT_TEAM_LABELS[team],
        zone: cleanLabel(slot.zone, 80), sector: cleanLabel(slot.sector, 80), position, location,
      };
      const assignments = slot.assignments ?? [];
      if (!assignments.length) {
        posts.push({ ...base, name: "A definir", status: "VAGO" });
        continue;
      }
      for (const assignment of assignments) {
        posts.push({
          ...base,
          name: cleanLabel(assignment.person?.displayName, 80) ?? "A definir",
          status: assignmentStatus(assignment.status),
        });
      }
    }
  }
  return posts;
}

function liturgyMoment(
  title: string, minutes: number, person: Candidate | null,
  microphone: string | null, equipment: string | null, notes: string | null,
): SuggestedMoment {
  return {
    title, minutes,
    responsible: person?.displayName ?? "A definir",
    responsiblePersonId: person?.personId ?? null,
    microphone, equipment, notes,
  };
}

/**
 * Liturgia de Riacho recuperada de buildRiachoLiturgy.
 * Pessoa só entra quando já está na escala ou no cadastro elegível. Equipe de apoio não vira nome inventado.
 * O rodízio, o intervalo e a indisponibilidade ficam em chooseRoleCandidate — não reiniciam a cada culto.
 */
export function buildServiceMoments(
  director: Candidate | null, preacher: Candidate | null, praise: Candidate | null,
  welcome: Candidate | null, rules: ServiceOrderRules,
  extra: { media?: Candidate | null; generosity?: Candidate | null; prayer?: Candidate | null; instrumental?: Candidate | null } = {},
): SuggestedMoment[] {
  const blessingPerson = rules.blessing === "PREACHER" ? preacher
    : rules.blessing === "LEADERSHIP" ? (extra.prayer ?? null)
    : null;
  const blessingNote = rules.blessing === "DESIGNATED"
    ? "Escolha manualmente quem realizará a bênção. Equipe de apoio: intercessão."
    : rules.blessing === "LEADERSHIP" && !blessingPerson
      ? "Responsável definido pela liderança pastoral. Equipe de apoio: intercessão."
      : "Equipe de apoio: intercessão.";
  const welcomeNote = welcome
    ? `Equipe de apoio: recepção e conexão. Recepção confirmada: ${welcome.displayName}.`
    : "Equipe de apoio: recepção e conexão.";
  const generosityNote = extra.generosity
    ? `Canal: Mic Diretor. Apoio confirmado: ${extra.generosity.displayName}. Equipe: ofertas, maquininhas e diaconia.`
    : "Canal: Mic Diretor. Equipe de apoio: ofertas, maquininhas e diaconia.";
  return [
    liturgyMoment("Vídeo Prelúdio", 10, extra.media ?? null, null, "Intercessão posicionada", "Função prevista: Mídia. Equipe de apoio: intercessão posicionada."),
    liturgyMoment("Louvor e Adoração", 25, praise, RIACHO_MICROPHONES.minister, "Backstage", "Equipe de apoio: backstage."),
    liturgyMoment("Momento de Acolher", 5, director, RIACHO_MICROPHONES.director, "Recepção / conexão", welcomeNote),
    liturgyMoment("IDB News", 5, extra.media ?? null, RIACHO_MICROPHONES.notices, "Mídia", "Canal: Mic Diretor."),
    liturgyMoment("Generosidade", 5, director, RIACHO_MICROPHONES.notices, "Ofertas / maquininhas / diaconia", generosityNote),
    liturgyMoment("Ministério de Louvor / Generosidade", 5, praise, RIACHO_MICROPHONES.minister, "Coleta", "Coleta durante o louvor."),
    liturgyMoment("Pregação e Ministração", 40, preacher, RIACHO_MICROPHONES.preacher, "Cerimonial", "Equipe de apoio: cerimonial."),
    liturgyMoment("Oração pelas Famílias / Bênção Apostólica", 8, blessingPerson, RIACHO_MICROPHONES.preacher, "Intercessão", blessingNote),
    liturgyMoment("Instrumental de Despedida", 5, extra.instrumental ?? null, null, "Backstage / recepção / conexão / estacionamento", "Equipe de apoio: backstage, recepção, conexão e estacionamento."),
  ];
}
