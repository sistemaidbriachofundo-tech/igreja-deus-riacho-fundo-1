"use client";

import { ConnectionJourney } from "./serving/ConnectionJourney";
import { GroupRequests } from "./GroupRequests";
import { PersonPortrait } from "./PersonPortrait";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { AppNavLink, AppShell, UIIcon, usePersonaAccess } from "./AppShell";
import { WorkspacePriorities } from "./WorkspacePriorities";
import { AdministrativeOverview } from "./AdministrativeOverview";
import { PastoralExecutiveDashboard } from "./PastoralExecutiveDashboard";
import { readTreasuryPosition, type TreasuryPosition } from "./TreasuryPanel";
import { ApiRequestError, apiGet, isForbidden, isUnauthorized, loadStoredToken } from "../lib/api";
import { readPanel } from "../lib/panel-read";
import { areasForRoles, isMemberOnly, ministryContextHref, type AppNavKey } from "../lib/persona-navigation";
import {
  currentPublishedEvents,
  formatPortalDate,
  parsePublishedHome,
} from "../lib/portal-live-data";
import { usePublishedResource } from "../lib/use-published-resource";
import { parseMyAgenda, assignmentStatusLabel } from "../lib/serving-rosters";
import s from "./persona-home.module.css";

type DeskKey =
  | "PLATFORM_ADMIN"
  | "SECRETARIA"
  | "PASTOR"
  | "TESOURARIA"
  | "LIDER_MINISTERIO"
  | "EDITOR_SITE"
  | "PUBLICADOR_SITE"
  | "MEMBRO";

const DESK_ORDER: readonly DeskKey[] = [
  "PLATFORM_ADMIN",
  "SECRETARIA",
  "PASTOR",
  "TESOURARIA",
  "LIDER_MINISTERIO",
  "EDITOR_SITE",
  "PUBLICADOR_SITE",
  "MEMBRO",
];

const DESK: Record<DeskKey, { title: string; lede: string }> = {
  PLATFORM_ADMIN: {
    title: "Governança Ministerial",
    lede: "Acompanhe a congregação e acesse as rotinas de trabalho da igreja.",
  },
  SECRETARIA: {
    title: "Mesa da secretaria",
    lede: "Admissões, pessoas e credenciais que pedem a sua atenção.",
  },
  PASTOR: {
    title: "Mesa pastoral",
    lede: "Cuidado da congregação, admissões e a vida dos ministérios.",
  },
  TESOURARIA: {
    title: "Mesa da tesouraria",
    lede: "Contas e lançamentos registrados para esta congregação.",
  },
  LIDER_MINISTERIO: {
    title: "Mesa da liderança",
    lede: "Ministérios, escalas e compromissos da sua equipe.",
  },
  EDITOR_SITE: {
    title: "Mesa de edição",
    lede: "Rascunhos e conteúdos da igreja, prontos para revisar.",
  },
  PUBLICADOR_SITE: {
    title: "Mesa de publicação",
    lede: "O que já pode ir ao ar no site da igreja.",
  },
  MEMBRO: {
    title: "Seu espaço",
    lede: "Sua carteirinha, sua escala e a agenda da igreja.",
  },
};

const TASK_LABEL: Partial<Record<AppNavKey, string>> = {
  pastoral: "Abrir mesa pastoral",
  membros: "Consultar pessoas",
  secretaria: "Ver admissões",
  carteirinha: "Abrir carteirinha",
  ministerios: "Ver ministérios",
  escalas: "Louvor",
  atmosfera: "Atmosfera",
  "meu-espaco": "Minha escala",
  "eventos-membro": "Ver eventos",
  "grupos-amizade": "Grupos de Amizade",
  tesouraria: "Abrir tesouraria",
  site: "Editar o portal",
};

const PRIMARY_TASKS: Record<DeskKey, readonly AppNavKey[]> = {
  PLATFORM_ADMIN: ["membros", "secretaria", "carteirinha", "ministerios"],
  SECRETARIA: ["membros", "secretaria", "carteirinha"],
  PASTOR: ["pastoral", "ministerios"],
  TESOURARIA: ["tesouraria"],
  LIDER_MINISTERIO: ["ministerios"],
  EDITOR_SITE: ["site"],
  PUBLICADOR_SITE: ["site"],
  MEMBRO: ["meu-espaco", "carteirinha", "eventos-membro", "grupos-amizade"],
};

const STATUS_LABEL: Record<string, string> = {
  ACTIVE: "Ativos",
  INACTIVE: "Inativos",
  PENDING_ADMISSION: "Em admissão",
  TRANSFERRED: "Transferidos",
  DRAFT: "Rascunho",
  AWAITING_DOCUMENTS: "Documentação",
  AWAITING_SECRETARIA: "Com a secretaria",
  AWAITING_PASTOR: "Com o pastor",
  APPROVED: "Aprovado",
  REJECTED: "Recusado",
  CANCELLED: "Cancelado",
  PENDING: "A confirmar",
  CONFIRMED: "Confirmada",
  DECLINED: "Recusada",
  SUBSTITUTED: "Substituída",
  PENDING_APPROVAL: "Aguardando aprovação",
  ASSET: "Ativo",
  LIABILITY: "Passivo",
  EQUITY: "Patrimônio",
  REVENUE: "Receita",
  EXPENSE: "Despesa",
  RASCUNHO: "Rascunho",
  PUBLICADO: "Publicado",
  PUBLISHED: "Publicado",
  BATISMO: "Batismo",
  TRANSFERENCIA: "Transferência",
  RECONCILIACAO: "Reconciliação",
  OUTRO: "Outro",
};

export type IndicatorCounts = {
  membershipsActive: number | null;
  membershipsPending: number | null;
  visitorsActive: number | null;
  admissionsOpen: number | null;
  transfersOpen: number | null;
  pastoralOpen: number | null;
  ministriesTotal: number | null;
  ministriesPublished: number | null;
  eventsPublished: number | null;
  eventsPublishedUpcoming: number | null;
  rostersDraft: number | null;
  rostersPublished: number | null;
  rosterAssignmentsPending: number | null;
};

export type StatusBar = { status: string; count: number };
export type NamedRow = { id: string; title: string; detail: string; when?: string; response?: "PENDING" | "CONFIRMED" };
export type OwnCard =
  | { state: "absent" }
  | { state: "active" | "revoked"; name: string; photoUrl?: string };
export type MoneyRow = { id: string; title: string; detail: string; amountCents: number };

const COUNT_KEYS = [
  "membershipsActive",
  "membershipsPending",
  "visitorsActive",
  "admissionsOpen",
  "transfersOpen",
  "pastoralOpen",
  "ministriesTotal",
  "ministriesPublished",
  "eventsPublished",
  "eventsPublishedUpcoming",
  "rostersDraft",
  "rostersPublished",
  "rosterAssignmentsPending",
] as const;

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function finite(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function labelOf(value: string | null | undefined): string {
  if (!value) return "Registrado";
  return STATUS_LABEL[value] ?? "Registrado";
}

export function deskKeyFor(roles: readonly string[]): DeskKey {
  return DESK_ORDER.find(role => roles.includes(role)) ?? "MEMBRO";
}

export function parseIndicatorCounts(value: unknown): IndicatorCounts | null {
  const counts = asRecord(asRecord(value)?.counts);
  if (!counts) return null;
  const read = (key: (typeof COUNT_KEYS)[number]) => {
    if (!(key in counts)) return null;
    return finite(counts[key]);
  };
  const parsed = {} as IndicatorCounts;
  for (const key of COUNT_KEYS) parsed[key] = read(key);
  return parsed;
}

export function parseMembershipBars(value: unknown): StatusBar[] | null {
  const byStatus = asRecord(asRecord(value)?.byStatus);
  if (!byStatus) return null;
  return Object.entries(byStatus).flatMap(([status, count]) => {
    const n = finite(count);
    return n !== null && n >= 0 ? [{ status, count: n }] : [];
  });
}

function rowsFrom(value: unknown, key: string): unknown[] | null {
  const row = asRecord(value);
  if (!row || !Array.isArray(row[key])) return null;
  return row[key] as unknown[];
}

export function parseAdmissions(value: unknown): NamedRow[] | null {
  const list = rowsFrom(value, "admissions");
  if (!list) return null;
  return list.flatMap(item => {
    const row = asRecord(item);
    const id = text(row?.id);
    if (!id) return [];
    const modality = labelOf(text(row?.modality));
    const status = labelOf(text(row?.status));
    return [{
      id,
      title: modality === "Registrado" ? "Admissão em aberto" : modality,
      detail: status,
      when: text(row?.personId) ?? undefined,
    }];
  });
}

export function parsePeople(value: unknown): NamedRow[] | null {
  const list = rowsFrom(value, "memberships");
  if (!list) return null;
  return list.flatMap(item => {
    const row = asRecord(item);
    const person = asRecord(row?.person);
    const id = text(person?.id) ?? text(row?.id);
    const name = text(person?.displayName);
    if (!id || !name) return [];
    const credential = text(row?.activeCredentialId);
    return [{
      id,
      title: name,
      detail: credential ? "Carteirinha ativa" : labelOf(text(row?.status) ?? text(person?.status)),
    }];
  });
}

export function parseMinistries(value: unknown): NamedRow[] | null {
  const list = rowsFrom(value, "ministries");
  if (!list) return null;
  return list.flatMap(item => {
    const row = asRecord(item);
    const id = text(row?.id);
    const name = text(row?.name);
    if (!id || !name) return [];
    return [{
      id,
      title: name,
      detail: text(row?.scheduleText) ?? labelOf(text(row?.publishStatus)),
      when: text(row?.slug) ?? undefined,
    }];
  });
}

export function parseEvents(value: unknown): NamedRow[] | null {
  const list = rowsFrom(value, "events");
  if (!list) return null;
  return list.flatMap(item => {
    const row = asRecord(item);
    const id = text(row?.id);
    const name = text(row?.name);
    const startsAt = text(row?.startsAt);
    if (!id || !name || !startsAt || !Number.isFinite(Date.parse(startsAt))) return [];
    return [{
      id,
      title: name,
      detail: text(row?.locationText) ?? formatPortalDate(startsAt).dayAndTime,
      when: startsAt,
    }];
  });
}

export function parseAssignments(value: unknown, now = Date.now()): NamedRow[] | null {
  try {
    return parseMyAgenda(value).assignments.flatMap(row => {
      const response = row.ownResponseStatus ?? row.status;
      if (row.rosterStatus !== "PUBLISHED" || Date.parse(row.serviceAt) < now ||
          !Number.isFinite(Date.parse(row.serviceAt)) ||
          (response !== "PENDING" && response !== "CONFIRMED")) return [];
      return [{ id: row.id, title: row.title,
        detail: [row.ministryName, row.moduleName ?? row.roleLabel].filter(Boolean).join(" · "),
        when: row.serviceAt, response }];
    }).sort((a,b) => Date.parse(a.when ?? "") - Date.parse(b.when ?? ""));
  } catch { return null; }
}

/** Lê só nome e situação. O conteúdo do QR não entra no painel. */
export function parseOwnCard(value: unknown): OwnCard | null {
  const row = asRecord(value);
  if (!row || !("card" in row)) return null;
  if (row.card === null) return { state: "absent" };
  const card = asRecord(row.card);
  if (!card) return null;
  const photoUrl = text(card.photoUrl);
  return { state: card.status === "REVOKED" ? "revoked" : "active", name: text(card.displayName) ?? "Membro", ...(photoUrl ? { photoUrl } : {}) };
}

export function parseAccounts(value: unknown): NamedRow[] | null {
  const list = rowsFrom(value, "accounts");
  if (!list) return null;
  return list.flatMap(item => {
    const row = asRecord(item);
    const id = text(row?.id);
    const name = text(row?.name);
    if (!id || !name) return [];
    const code = text(row?.code);
    return [{
      id,
      title: name,
      detail: [code, labelOf(text(row?.type))].filter(Boolean).join(" · "),
    }];
  });
}

export function parseEntries(value: unknown): MoneyRow[] | null {
  const list = rowsFrom(value, "entries");
  if (!list) return null;
  return list.flatMap(item => {
    const row = asRecord(item);
    const id = text(row?.id);
    const title = text(row?.description);
    const amountCents = finite(row?.amountCents);
    if (!id || !title || amountCents === null) return [];
    return [{
      id,
      title,
      detail: labelOf(text(row?.status)),
      amountCents,
    }];
  });
}

export function parseContents(value: unknown): NamedRow[] | null {
  const list = rowsFrom(value, "contents");
  if (!list) return null;
  return list.flatMap(item => {
    const row = asRecord(item);
    const id = text(row?.id);
    const title = text(row?.title);
    if (!id || !title) return [];
    return [{ id, title, detail: labelOf(text(row?.status)) }];
  });
}

function hasRole(roles: readonly string[], ...need: string[]) {
  return need.some(role => roles.includes(role));
}

function greeting(now = new Date()): string {
  const hour = Number(new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    hourCycle: "h23",
    timeZone: "America/Sao_Paulo",
  }).format(now));
  if (hour < 12) return "Bom dia";
  if (hour < 18) return "Boa tarde";
  return "Boa noite";
}

function spDayKey(value: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    timeZone: "America/Sao_Paulo",
  }).format(value);
  return parts;
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? "";
  const last = parts.length > 1 ? parts[parts.length - 1]?.[0] ?? "" : "";
  const letters = (first + last).toLocaleUpperCase("pt-BR");
  return letters || "•";
}

function formatCents(cents: number): string {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(cents / 100);
}

function upcoming(rows: NamedRow[], now = Date.now()): NamedRow[] {
  return rows
    .filter(row => !row.when || Date.parse(row.when) >= now - 60 * 60 * 1000)
    .sort((a, b) => Date.parse(a.when ?? "") - Date.parse(b.when ?? ""))
    .slice(0, 4);
}

type Slot<T> = { state: "skip" | "loading" | "ready" | "empty" | "error" | "unauthorized"; data: T | null };

const skip = <T,>(): Slot<T> => ({ state: "skip", data: null });

/** 403 some com o bloco. 401 encerra a mesa. Outra falha não vira zero. */
export function readFailure(error: unknown): "forbidden" | "unauthorized" | "error" {
  if (isUnauthorized(error) || (error instanceof ApiRequestError && error.status === 401)) return "unauthorized";
  if (isForbidden(error) || (error instanceof ApiRequestError && error.status === 403)) return "forbidden";
  return "error";
}

async function loadSlot<T>(
  token: string,
  path: string,
  parse: (value: unknown) => T | null,
  fresh = false,
): Promise<Slot<T>> {
  try {
    const raw = await readPanel(token, path, () => apiGet<unknown>(path, token), { fresh });
    const data = parse(raw);
    if (data === null) return { state: "error", data: null };
    return { state: "ready", data };
  } catch (error) {
    const failure = readFailure(error);
    if (failure === "forbidden") return skip();
    if (failure === "unauthorized") return { state: "unauthorized", data: null };
    return { state: "error", data: null };
  }
}

/**
 * Leituras da mesa. Antes: resumo, vínculos, admissões, ficha inteira,
 * ministérios (de novo), eventos, escala pessoal e carteirinha, tudo
 * esperando a mais lenta. Agora a ficha e a escala pessoal ficam nas
 * próprias telas, e ministérios é a mesma leitura do menu.
 */
export function dashboardPaths(roles: readonly string[]): string[] {
  const staff = hasRole(roles, "SECRETARIA", "PASTOR", "PLATFORM_ADMIN");
  const leader = hasRole(roles, "LIDER_MINISTERIO");
  const treasury = hasRole(roles, "TESOURARIA");
  const editor = hasRole(roles, "EDITOR_SITE", "PUBLICADOR_SITE");
  const paths: string[] = [];
  if (staff || leader) paths.push("/indicators/summary");
  if (staff) paths.push("/indicators/membership");
  if (staff) paths.push("/admissions");
  if ((staff || leader) && !roles.includes("PLATFORM_ADMIN")) paths.push("/ministries");
  if (staff || leader) paths.push("/events");
  if (isMemberOnly(roles)) paths.push("/rosters/me", "/credentials/me");
  if (treasury) paths.push("/ledger/accounts", "/ledger/entries");
  if (roles.includes("PLATFORM_ADMIN")) paths.push("/treasury/position");
  if (editor && !staff) paths.push("/cms/contents");
  return paths;
}

type Mesa = {
  phase: "idle" | "loading" | "ready" | "signed-out";
  partial: boolean;
  counts: IndicatorCounts | null;
  bars: StatusBar[] | null;
  admissions: NamedRow[] | null;
  people: NamedRow[] | null;
  ministries: NamedRow[] | null;
  events: NamedRow[] | null;
  assignments: NamedRow[] | null;
  card: OwnCard | null;
  accounts: NamedRow[] | null;
  entries: MoneyRow[] | null;
  treasuryPosition: TreasuryPosition | null;
  contents: NamedRow[] | null;
};

const IDLE: Mesa = {
  phase: "idle",
  partial: false,
  counts: null,
  bars: null,
  admissions: null,
  people: null,
  ministries: null,
  events: null,
  assignments: null,
  card: null,
  accounts: null,
  entries: null,
  treasuryPosition: null,
  contents: null,
};

function WeekStrip({ marks }: { marks: ReadonlySet<string> }) {
  const todayKey = spDayKey(new Date());
  const parts = new Intl.DateTimeFormat("en-US", {
    day: "2-digit", month: "2-digit", year: "numeric", timeZone: "America/Sao_Paulo",
  }).formatToParts(new Date());
  const get = (key: string) => Number(parts.find(part => part.type === key)?.value ?? 0);
  const today = new Date(Date.UTC(get("year"), get("month") - 1, get("day"), 15));
  const monday = new Date(today.getTime() - ((today.getUTCDay() + 6) % 7) * 86400000);
  const labels = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];
  return (
    <div className={s.week} aria-label="Semana atual">
      {labels.map((label, index) => {
        const date = new Date(monday.getTime() + index * 86400000);
        const key = spDayKey(date);
        const isToday = key === todayKey;
        return (
          <div key={label} className={isToday ? s.weekToday : s.weekDay} aria-current={isToday ? "date" : undefined} data-marked={marks.has(key) ? "true" : undefined}>
            <span>{label}</span>
            <strong>{String(date.getUTCDate()).padStart(2, "0")}</strong>
          </div>
        );
      })}
    </div>
  );
}

function Metric({ label, value, href, hint, icon, loading }: { label: string; value: number | null; href?: string; hint: string; icon?: Parameters<typeof UIIcon>[0]["name"]; loading?: boolean }) {
  const body = (
    <>
      <span className={s.metricLabel}>{label}{icon && <UIIcon name={icon} size={19} />}</span>
      {value === null && loading ? <em className={s.skeleton} aria-hidden="true" /> : <strong>{value?.toLocaleString("pt-BR") ?? "—"}</strong>}
      <small>{hint}</small>
    </>
  );
  if (!href || value === null) {
    return <article className={s.metric} data-icon={icon} aria-busy={value === null && loading}>{body}</article>;
  }
  return <AppNavLink className={s.metric} href={href} data-icon={icon}>{body}</AppNavLink>;
}

function RowList({ rows, hrefFor, empty }: {
  rows: NamedRow[];
  hrefFor: (row: NamedRow) => string;
  empty: string;
}) {
  if (rows.length === 0) return <p className={s.empty}>{empty}</p>;
  return (
    <ul className={s.list}>
      {rows.slice(0, 5).map(row => (
        <li key={row.id}>
          <AppNavLink href={hrefFor(row)}>
            <span className={s.avatar} aria-hidden="true">{initials(row.title)}</span>
            <span className={s.rowText}><strong>{row.title}</strong><small>{row.detail}</small></span>
            <UIIcon name="chevron" size={16} />
          </AppNavLink>
        </li>
      ))}
    </ul>
  );
}

function Panel({ title, action, children, id, featured = false }: { title: string; action?: ReactNode; children: ReactNode; id?: string; featured?: boolean }) {
  return (
    <section className={s.panel} id={id} data-featured={featured ? "minha-escala" : undefined} aria-labelledby={id ? `${id}-titulo` : undefined}>
      <header className={s.panelHead}>
        <h2 id={id ? `${id}-titulo` : undefined}>{title}</h2>
        {action}
      </header>
      {children}
    </section>
  );
}

const PARSERS = {
  "/indicators/summary": parseIndicatorCounts,
  "/indicators/membership": parseMembershipBars,
  "/admissions": parseAdmissions,
  "/ministries": parseMinistries,
  "/events": parseEvents,
  "/rosters/me": parseAssignments,
  "/credentials/me": parseOwnCard,
  "/ledger/accounts": parseAccounts,
  "/ledger/entries": parseEntries,
  "/treasury/position": readTreasuryPosition,
  "/cms/contents": parseContents,
} as const;

type MesaPath = keyof typeof PARSERS;

function applyPath(current: Mesa, path: MesaPath, slot: Slot<unknown>): Mesa {
  if (slot.state === "unauthorized") return { ...current, phase: "signed-out", partial: false };
  const next: Mesa = { ...current };
  if (slot.state === "error") next.partial = true;
  if (slot.state !== "ready") return next;
  if (path === "/indicators/summary") next.counts = slot.data as IndicatorCounts;
  if (path === "/indicators/membership") next.bars = slot.data as StatusBar[];
  if (path === "/admissions") next.admissions = slot.data as NamedRow[];
  if (path === "/ministries") next.ministries = slot.data as NamedRow[];
  if (path === "/events") next.events = slot.data as NamedRow[];
  if (path === "/rosters/me") next.assignments = slot.data as NamedRow[];
  if (path === "/credentials/me") next.card = slot.data as OwnCard;
  if (path === "/ledger/accounts") next.accounts = slot.data as NamedRow[];
  if (path === "/ledger/entries") next.entries = slot.data as MoneyRow[];
  if (path === "/treasury/position") next.treasuryPosition = slot.data as TreasuryPosition;
  if (path === "/cms/contents") next.contents = slot.data as NamedRow[];
  return next;
}

function useMesa(roles: readonly string[], reload: number): Mesa {
  const [mesa, setMesa] = useState<Mesa>(IDLE);
  const signature = roles.join(",");
  const priorRoles = useRef("");
  useEffect(() => {
    const token = loadStoredToken();
    if (!token) {
      setMesa({ ...IDLE, phase: "signed-out" });
      return;
    }
    const roleList = signature ? signature.split(",") : [];
    const paths = dashboardPaths(roleList).filter((path): path is MesaPath => path in PARSERS);
    let cancelled = false;
    let left = paths.length;
    // Atualizar indicadores em segundo plano sem desmontar valores já exibidos
    // para o MESMO perfil. Uma mudança de sessão/papel sempre limpa os dados.
    const sameRoles = priorRoles.current === signature;
    priorRoles.current = signature;
    setMesa(current => sameRoles && current.phase === "ready"
      ? { ...current, phase: paths.length === 0 ? "ready" : "loading" }
      : { ...IDLE, phase: paths.length === 0 ? "ready" : "loading" });
    for (const path of paths) {
      const parse = PARSERS[path] as (value: unknown) => unknown;
      void loadSlot(token, path, parse, reload > 0).then(slot => {
        if (cancelled) return;
        left -= 1;
        setMesa(current => {
          if (current.phase === "signed-out" && slot.state !== "unauthorized") return current;
          const next = applyPath(current, path, slot);
          if (next.phase !== "signed-out" && left === 0) next.phase = "ready";
          return next;
        });
      });
    }
    return () => { cancelled = true; };
  }, [signature, reload]);
  return mesa;
}

function PublicAgendaSource({ onRows }: { onRows: (rows: NamedRow[] | null) => void }) {
  const published = usePublishedResource("/public/home", parsePublishedHome);
  useEffect(() => {
    if (published.status === "loading") {
      onRows(null);
      return;
    }
    if (published.status === "ready" && published.data) {
      onRows(currentPublishedEvents(published.data.featuredEvents).map(event => ({
        id: event.id,
        title: event.name,
        detail: event.locationText ?? formatPortalDate(event.startsAt).dayAndTime,
        when: event.startsAt,
      })));
      return;
    }
    onRows([]);
  }, [onRows, published.data, published.status]);
  return null;
}

export function PersonaHome() {
  return (
    <AppShell active="visao" meta="Início">
      <PersonaBoard />
    </AppShell>
  );
}

export function PersonaBoard() {
  const access = usePersonaAccess();
  const [reload, setReload] = useState(0);
  const [publicRows, setPublicRows] = useState<NamedRow[] | null>(null);
  const onPublicRows = useCallback((rows: NamedRow[] | null) => setPublicRows(rows), []);
  const roles = access.kind === "ready" ? access.roles : [];
  const mesa = useMesa(roles, access.kind === "ready" ? reload : 0);
  const showPublicAgenda = access.kind === "ready" && !dashboardPaths(roles).includes("/events");
  if (access.kind !== "ready") return null;

  const deskKey = deskKeyFor(access.roles);
  const desk = DESK[deskKey];
  const memberView = isMemberOnly(access.roles);
  const areas = areasForRoles(access.roles);
  const tasks = PRIMARY_TASKS[deskKey].flatMap(key => {
    const area = areas.find(item => item.key === key);
    return area && TASK_LABEL[key] ? [area] : [];
  });
  const staff = hasRole(access.roles, "SECRETARIA", "PASTOR", "PLATFORM_ADMIN");
  const leader = hasRole(access.roles, "LIDER_MINISTERIO");
  const treasury = hasRole(access.roles, "TESOURARIA");
  const loading = mesa.phase === "idle" || mesa.phase === "loading";
  const counts = mesa.counts;
  // A tela inicial do Pastor é a Mesa Pastoral completa, sem um segundo
  // painel de atalhos redundante. O endereço /app/pastoral/ usa este mesmo dashboard.
  if (deskKey === "PASTOR") {
    return <PastoralExecutiveDashboard roles={access.roles} />;
  }
  if (deskKey === "PLATFORM_ADMIN") {
    return <div className={s.board}><AdministrativeOverview counts={counts} distribution={mesa.bars}
      admissions={mesa.admissions} events={mesa.events}
      treasuryPosition={mesa.treasuryPosition}
      loading={loading} partial={mesa.partial} signedOut={mesa.phase === "signed-out"}
      onRefresh={() => setReload(value => value + 1)} />
      <WorkspacePriorities showService showDecisions revision={reload} />
    </div>;
  }
  const summaryReady = counts !== null;
  const agenda = mesa.events ?? (showPublicAgenda ? publicRows : null);
  const agendaRows = agenda ? upcoming(agenda) : [];
  const marks = new Set(agendaRows.flatMap(row => row.when ? [spDayKey(new Date(row.when))] : []));
  const showChart = staff && (mesa.bars !== null || loading);
  const pendingAssignments = (mesa.assignments ?? []).filter(row => row.response === "PENDING");
  const nextAssignment = mesa.assignments?.[0];

  const metrics: Array<Parameters<typeof Metric>[0]> = [];
  if (staff || leader) {
    if (staff && (summaryReady || loading)) {
      metrics.push(
        { label: "Membros ativos", value: summaryReady ? counts.membershipsActive : null, href: "/app/membros/", hint: "Vínculos ativos na congregação", icon: "people" },
        { label: "Admissões em aberto", value: summaryReady ? counts.admissionsOpen : null, href: "/app/secretaria/", hint: "Protocolos em andamento", icon: "layers" },
      );
      if (summaryReady && counts.pastoralOpen !== null && counts.pastoralOpen !== undefined) {
        metrics.push({ label: "Cuidado pastoral", value: counts.pastoralOpen, href: "/app/pastoral/", hint: "Acompanhamentos abertos" });
      }
    }
    if (summaryReady || loading) {
      metrics.push(
        { label: "Ministérios", value: summaryReady ? counts.ministriesTotal : null, href: "/app/ministerios/", hint: "Equipes da congregação", icon: "family" },
        { label: "Próximos eventos", value: summaryReady ? counts.eventsPublishedUpcoming : null, href: "/#agenda", hint: "Agenda publicada", icon: "calendar" },
      );
    }
    if (leader && !staff && (summaryReady || loading)) {
      metrics.push({ label: "Confirmações pendentes", value: summaryReady ? counts.rosterAssignmentsPending : null, href: "/app/ministerios/", hint: "No seu ministério" });
    }
  }
  if (treasury) {
    metrics.push(
      { label: "Contas", value: mesa.accounts?.length ?? null, href: "/app/tesouraria/", hint: "Plano registrado" },
      { label: "Lançamentos", value: mesa.entries?.length ?? null, href: "/app/tesouraria/", hint: "Movimentos registrados" },
    );
  }
  const visibleMetrics = metrics.filter(item => item.value !== null || loading);

  return (
    <div className={s.board} data-persona-home={access.roles.join(",")} data-desk={deskKey} data-layout={memberView ? "membro" : "admin"}>
      {showPublicAgenda ? <PublicAgendaSource onRows={onPublicRows} /> : null}
      <header className={s.intro}>
        <div>
          <p className={s.greeting}>{greeting()}</p>
          <h1>{desk.title}</h1>
          <p className={s.lede}>{desk.lede}</p>
        </div>
        <div className={s.introAside}>
          <button type="button" className={s.refresh} onClick={() => setReload(value => value + 1)} disabled={mesa.phase === "loading"}>
            <UIIcon name="refresh" size={16} /> Atualizar
          </button>
        </div>
      </header>

      {mesa.partial && <p className={s.note} role="status">Algumas informações não carregaram. Use Atualizar para tentar novamente.</p>}
      {mesa.phase === "signed-out" && <p className={s.note} role="status">Entre novamente para ver os registros da sua conta.</p>}

      {memberView && <div className={s.memberStack} data-member-focus="escala">
        <Panel id="avisos" title="Minha escala" featured action={<AppNavLink href="/app/servir/meu-espaco/">Ver todas</AppNavLink>}>
          {mesa.assignments === null ? <p className={s.empty} role="status">{loading ? "Carregando sua escala…" : "Não foi possível consultar sua escala."}</p>
            : <>
              <div className={s.memberNext} data-member-next={nextAssignment ? "scheduled" : "empty"}>
                <span className={s.memberIcon}><UIIcon name="calendar" size={24} /></span>
                <div className={s.memberNextCopy}>
                  <small>{nextAssignment ? "PRÓXIMO COMPROMISSO" : "SEM ESCALA PUBLICADA"}</small>
                  <strong>{nextAssignment?.title ?? "Nenhuma escala publicada para você"}</strong>
                  {nextAssignment ? <>
                    <span>{nextAssignment.when ? formatPortalDate(nextAssignment.when).dayAndTime : ""}</span>
                    <span>{nextAssignment.detail}</span>
                    <span className={s.memberResponse} data-response={nextAssignment.response}>{nextAssignment.response ? assignmentStatusLabel[nextAssignment.response] : ""}</span>
                  </> : <span>Quando a liderança publicar o próximo compromisso, ele aparece aqui para você confirmar ou recusar.</span>}
                </div>
              </div>
              {nextAssignment?.response === "PENDING" ? (
                <div className={s.memberResponseActions}>
                  <AppNavLink className={s.memberPrimary} href={`/app/servir/meu-espaco/#escala-${encodeURIComponent(nextAssignment.id)}`}>
                    Confirmar presença
                  </AppNavLink>
                  <AppNavLink className={s.memberSecondary} href={`/app/servir/meu-espaco/#escala-${encodeURIComponent(nextAssignment.id)}`}>
                    Não posso servir
                  </AppNavLink>
                </div>
              ) : nextAssignment ? (
                <AppNavLink className={s.memberPrimary} href={`/app/servir/meu-espaco/#escala-${encodeURIComponent(nextAssignment.id)}`}>
                  Ver meu compromisso <UIIcon name="chevron" size={16} />
                </AppNavLink>
              ) : null}
              {pendingAssignments.length > 1 && <p className={s.memberPending}><UIIcon name="calendar" size={17} /> {pendingAssignments.length} escalas aguardando sua resposta <AppNavLink href="/app/servir/meu-espaco/">Consultar</AppNavLink></p>}
            </>}
        </Panel>
        {mesa.card && mesa.card.state !== "absent" && (
          <AppNavLink className={s.memberCredential} href="/app/membros/carteirinha/">
            <PersonPortrait name={mesa.card.name} photoUrl={mesa.card.photoUrl} size="small" />
            <span className={s.rowText}>
              <strong>{mesa.card.name}</strong>
              <small>{mesa.card.state === "active" ? "Carteirinha ativa" : "Carteirinha revogada"}</small>
            </span>
            <UIIcon name="chevron" size={16} />
          </AppNavLink>
        )}
      </div>}

      <nav className={s.actions} aria-label="Ações rápidas" data-priority={memberView ? "membro" : undefined}>
          {tasks.map(task => (
            <AppNavLink key={task.key} href={task.href}><UIIcon name={task.icon} size={17} />{TASK_LABEL[task.key]}</AppNavLink>
          ))}
          {memberView && <AppNavLink href="/app/servir/meu-espaco/#pesquisa-de-servico"><UIIcon name="calendar" size={17} /> Disponibilidade</AppNavLink>}
      </nav>

      {(staff || leader) && <WorkspacePriorities showService={leader} showDecisions={staff} revision={reload} />}

      {visibleMetrics.length > 0 && (
        <section className={s.metrics} aria-label="Indicadores" aria-busy={loading}>
          {visibleMetrics.map(item => <Metric key={item.label} {...item} loading={loading} />)}
        </section>
      )}

      <div className={s.columns}>
        <Panel title="Agenda" action={<AppNavLink href={memberView ? "/app/eventos/" : "/#agenda"}>Ver agenda</AppNavLink>}>
          <WeekStrip marks={marks} />
          {agenda === null && <p className={s.empty}>{loading || showPublicAgenda ? "Carregando a agenda…" : "Agenda indisponível no momento."}</p>}
          {agendaRows.length > 0 ? (
            <ul className={s.agenda}>
              {agendaRows.map(event => (
                <li key={event.id}>
                  <AppNavLink href={memberView ? "/app/eventos/" : "/#agenda"}>
                    <span className={s.dateMark}>
                      <strong>{event.when ? formatPortalDate(event.when).day : "—"}</strong>
                      {event.when ? formatPortalDate(event.when).month : ""}
                    </span>
                    <span><strong>{event.title}</strong><small>{event.detail}</small></span>
                  </AppNavLink>
                </li>
              ))}
            </ul>
          ) : agenda !== null ? (
            <p className={s.empty}>{memberView ? "Nenhum evento próximo publicado. A agenda aparece aqui quando a igreja marcar um encontro." : "Nenhum evento próximo publicado."}</p>
          ) : null}
        </Panel>
      </div>

      {!memberView && <div className={s.columns}>
        {showChart && (
          <Panel title="Situação dos vínculos">
            {mesa.bars === null ? <p className={s.empty}>Carregando a distribuição…</p> : mesa.bars.length === 0 ? (
              <p className={s.empty}>Nenhum vínculo registrado.</p>
            ) : (
              <ul className={s.bars} aria-label="Quantidade por situação">
                {mesa.bars.map(bar => (
                  <li key={bar.status}>
                    <span>{labelOf(bar.status)}</span>
                    <span className={s.track}><span style={{ flexGrow: bar.count }} /></span>
                    <strong>{bar.count}</strong>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        )}

        {(staff || leader) && (
          <Panel title="Ministérios" action={<AppNavLink href="/app/ministerios/">Abrir</AppNavLink>}>
            {mesa.ministries === null ? <p className={s.empty}>{loading ? "Carregando ministérios…" : "Ministérios indisponíveis no momento."}</p> : (
              <RowList
                rows={mesa.ministries ?? []}
                hrefFor={row => row.when ? ministryContextHref({ id: row.id }) : "/app/ministerios/"}
                empty="Nenhum ministério disponível para este perfil."
              />
            )}
          </Panel>
        )}

        {treasury && (
          <Panel title="Lançamentos" action={<AppNavLink href="/app/tesouraria/">Abrir tesouraria</AppNavLink>}>
            {mesa.entries === null ? <p className={s.empty}>Carregando lançamentos…</p> : mesa.entries.length > 0 ? (
              <ul className={s.list}>
                {mesa.entries.slice(0, 5).map(entry => (
                  <li key={entry.id}>
                    <AppNavLink href="/app/tesouraria/">
                      <span className={s.rowText}><strong>{entry.title}</strong><small>{entry.detail}</small></span>
                      <span className={s.money}>{formatCents(entry.amountCents)}</span>
                    </AppNavLink>
                  </li>
                ))}
              </ul>
            ) : <p className={s.empty}>Nenhum lançamento registrado.</p>}
          </Panel>
        )}

        {mesa.contents && (
          <Panel title="Conteúdos" action={<AppNavLink href="/app/site/">Abrir o site</AppNavLink>}>
            <RowList rows={mesa.contents} hrefFor={() => "/app/site/"} empty="Nenhum conteúdo registrado." />
          </Panel>
        )}
      </div>}
      {loadStoredToken() && <GroupRequests token={loadStoredToken() ?? ""} />}
      {memberView && <details className={s.memberTrail}>
        <summary>Trilha da Conexão</summary>
        <ConnectionJourney compact />
      </details>}
    </div>
  );
}
