"use client";

import { useEffect, useRef, useState } from "react";
import { apiGetBlob, apiPost, ApiRequestError } from "../../lib/api";
import { dasError } from "../../lib/das-operations";
import { rosterModuleContains, rosterPositionSummary, type EscalaModuleRules, type EscalaPanel, type MinistryEscala } from "../../lib/ministry-presentation";
import { escalaStatusLabel, meuEspacoHref, ministryHref } from "../../lib/ministry-view";
import { withBasePath } from "../../lib/paths";
import { nextCultOnDay, dayRosterMark } from "../../lib/rf1-layout";
import { churchDayKey } from "../../lib/serving-rosters";
import { UIIcon } from "../AppShell";
import { Rf1MonthCalendar, Rf1Stage } from "../rf1/Rf1RosterVisuals";
import { useActionConfirmation } from "../ui/ActionConfirmation";
import { MonthlyRosterPreview } from "./MonthlyRosterPreview";
import { RosterActions, RosterEditor, type RosterActionsProps } from "./RosterEditor";
import { RosterModuleCatalog } from "./RosterModuleCatalog";
import { RosterCapacitySettings } from "./RosterCapacitySettings";
import { RepertoireDesk } from "../serving/RepertoireDesk";
import { RosterPreviewPanel } from "../serving/RosterPreviewPanel";
import { RosterRecurringAvailability } from "./RosterRecurringAvailability";
import { RosterDistribution, RosterMonthTable, RosterPositionSummary, RosterReadOnlyPositions } from "./RosterOverview";
import { assignmentPeople, normalizeRosterSearch, rosterDistribution, rosterMatchesSearch, rosterMemberNames } from "../../lib/roster-overview";
import s from "./roster-showcase.module.css";

const churchZone = "America/Sao_Paulo";
const weekday = new Intl.DateTimeFormat("pt-BR", { timeZone: churchZone, weekday: "short" });
const fullDate = new Intl.DateTimeFormat("pt-BR", { timeZone: churchZone, weekday: "long", day: "numeric", month: "long" });
const hourLabel = new Intl.DateTimeFormat("pt-BR", { timeZone: churchZone, hour: "2-digit", minute: "2-digit" });
const shortDate = new Intl.DateTimeFormat("pt-BR", { timeZone: churchZone, weekday: "short", day: "2-digit", month: "2-digit" });
const monthLabel = new Intl.DateTimeFormat("pt-BR", { timeZone: churchZone, month: "long", year: "numeric" });

function teamCoverage(roster: MinistryEscala) {
  return rosterPositionSummary(roster.positions ?? []);
}

function matchesStatus(roster: MinistryEscala, status: string) {
  if (status === "OPEN") return roster.status !== "CLOSED" && teamCoverage(roster).open > 0;
  if (status === "PENDING") return roster.status === "PUBLISHED" && teamCoverage(roster).pending > 0;
  return !status || roster.status === status;
}

function shiftMonth(month: string, step: number) {
  const [year, value] = month.split("-").map(Number);
  return new Date(Date.UTC(year, value - 1 + step, 1)).toISOString().slice(0, 7);
}

function cultTitle(when: Date) {
  const day = weekday.format(when).toLocaleLowerCase("pt-BR");
  const hour = Number(hourLabel.format(when).split(":")[0]);
  if (day.startsWith("qui")) return "Culto da Família";
  if (day.startsWith("dom")) return hour < 12 ? "Culto da manhã" : "Culto da noite";
  return "Culto";
}

type Props = {
  ministryId: string;
  ministryName: string;
  panel: EscalaPanel;
  escalaId?: string;
  shortcut: { href: string; label: string } | null;
  volunteerPortal: boolean;
  /** Layout comum das escalas de todos os ministérios. */
  kairos?: boolean;
  /** Regras/repertório exclusivos do Louvor (instrumentos). */
  louvor?: boolean;
  memberCount?: number | null;
  onOpen: (escalaId?: string) => void;
  actions?: RosterActionsProps;
};

export function RosterShowcase({ ministryId, ministryName, panel, escalaId, shortcut, volunteerPortal, kairos, louvor, memberCount = null, onOpen, actions }: Props) {
  const kairosUi = kairos ?? true;
  const { confirm, confirmation } = useActionConfirmation();
  const [publishing, setPublishing] = useState("");
  const [notice, setNotice] = useState("");
  const [moduleFilter, setModuleFilter] = useState("");
  const [monthFilter, setMonthFilter] = useState(() => {
    const linked = panel.kind === "ready" ? panel.items.find(item => item.id === escalaId) : undefined;
    return churchDayKey(linked?.serviceAt ?? new Date().toISOString()).slice(0, 7);
  });
  const [search, setSearch] = useState("");
  const [view, setView] = useState<"cult" | "month" | "calendar" | "people">("cult");
  const [statusFilter, setStatusFilter] = useState("");
  const [tool, setTool] = useState<"modules" | "draw" | "availability" | "capacity" | null>(null);
  const [updatedRules, setUpdatedRules] = useState<Record<string, EscalaModuleRules>>({});
  const [download, setDownload] = useState("");
  const [downloadError, setDownloadError] = useState("");
  const [recalculate, setRecalculate] = useState(false);
  const [focusDay, setFocusDay] = useState("");
  const handledLink = useRef("");
  const [pendingPost, setPendingPost] = useState("");
  const details = useRef<HTMLElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const ready = panel.kind === "ready";
  const canEditModules = ready && panel.permissions?.scope !== "modules" && Boolean(actions);
  useEffect(() => {
    if (canEditModules && new URLSearchParams(window.location.search).get("config") === "regras") setTool("modules");
  }, [canEditModules]);
  const visibleRoster = ready && panel.items.some(item => item.id === escalaId);
  useEffect(() => {
    if (escalaId && details.current) {
      const hash = window.location.hash.slice(1);
      const target = /^(posto|trocar)-/.test(hash) ? document.getElementById(hash) : null;
      if (target instanceof HTMLDetailsElement && details.current.contains(target)) target.open = true;
      const fallback = hash.startsWith("trocar-") ? document.getElementById("posto-" + hash.slice(7)) : null;
      const anchor = target ?? fallback;
      const focus = anchor && details.current.contains(anchor) ? anchor : details.current;
      focus.focus({ preventScroll: true });
      focus.scrollIntoView({ block: "start" });
    } else if (returnFocus.current) {
      returnFocus.current.focus();
      returnFocus.current = null;
    }
  }, [escalaId, visibleRoster]);
  useEffect(() => {
    if (!pendingPost) return;
    const node = document.getElementById("posto-" + pendingPost);
    if (!node && !visibleRoster) return;
    const action = node?.querySelector<HTMLDetailsElement>('details[data-position-action="assign"]')
      ?? node?.querySelector<HTMLDetailsElement>('details[id^="trocar-"]');
    if (action) action.open = true;
    node?.focus({ preventScroll: true });
    node?.scrollIntoView({ block: "center", behavior: "auto" });
    if (node || visibleRoster) setPendingPost("");
  }, [pendingPost, escalaId, visibleRoster, view]);

  const linkedRoster = panel.kind === "ready" && escalaId ? panel.items.find(item => item.id === escalaId) : undefined;
  const linkedMonth = linkedRoster ? churchDayKey(linkedRoster.serviceAt).slice(0, 7) : "";
  useEffect(() => {
    if (!escalaId) {
      handledLink.current = "";
      return;
    }
    if (!linkedMonth) return;
    const key = escalaId + "|" + linkedMonth;
    if (handledLink.current === key) return;
    handledLink.current = key;
    setMonthFilter(linkedMonth);
    if (linkedRoster) {
      const moduleNames = new Map((panel.kind === "ready" ? panel.modules ?? [] : []).map(module => [module.id, module.name]));
      if ((moduleFilter && linkedRoster.moduleId !== moduleFilter) ||
          !rosterMatchesSearch(linkedRoster, search, moduleNames, rosterMemberNames(actions?.members)) ||
          (statusFilter && !matchesStatus(linkedRoster, statusFilter))) {
        setModuleFilter("");
        setSearch("");
        setStatusFilter("");
      }
    }
    // Only a newly opened roster should change the month or clear filters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [escalaId, linkedMonth]);

  if (panel.kind !== "ready") return <p className={s.empty} role="status">{panel.kind === "hidden"
    ? "As escalas deste ministério não foram consultadas." : panel.message}</p>;

  const names = rosterMemberNames(actions?.members);
  const modules = (panel.modules ?? []).map(module => updatedRules[module.id] ? { ...module, rules: updatedRules[module.id] } : module);
  const selectedModule = modules.find(module => module.id === moduleFilter);
  const moduleNames = new Map(modules.map(module => [module.id, module.name]));
  const grouped = new Map<string, MinistryEscala[]>();
  const items = panel.items.filter(roster => {
    if (selectedModule && roster.moduleId !== selectedModule.id) return false;
    if (!churchDayKey(roster.serviceAt).startsWith(monthFilter)) return false;
    if (!rosterMatchesSearch(roster, search, moduleNames, names)) return false;
    return matchesStatus(roster, statusFilter);
  }).sort((left, right) => Date.parse(left.serviceAt) - Date.parse(right.serviceAt));
  for (const roster of items) {
    const key = new Date(roster.serviceAt).toISOString();
    const existing = grouped.get(key);
    if (existing) existing.push(roster);
    else grouped.set(key, [roster]);
  }
  const totals = items.filter(roster => roster.status !== "CLOSED").reduce((sum, roster) => {
    const coverage = teamCoverage(roster);
    return {
      open: sum.open + coverage.open,
      pending: sum.pending + (roster.status === "PUBLISHED" ? coverage.pending : 0),
      confirmed: sum.confirmed + coverage.confirmed,
    };
  }, { open: 0, pending: 0, confirmed: 0 });
  const selected = items.find(roster => roster.id === escalaId)
    ?? items.find(roster => Date.parse(roster.serviceAt) >= Date.now())
    ?? items[0];
  const moduleOnly = panel.permissions?.scope === "modules";
  const canPublishMonth = panel.permissions?.manageRosterMonth === true;
  const canGenerateMonth = !volunteerPortal || (panel.permissions?.manageRosterMonth ?? !moduleOnly);
  const monthDrafts = panel.items.filter(roster => roster.status === "DRAFT" && roster.positions?.length &&
    churchDayKey(roster.serviceAt).slice(0, 7) === monthFilter);
  const access = actions && (!moduleOnly || modules.length > 0) && {
    ...actions, modules, moduleId: selectedModule?.id ?? (moduleOnly ? modules[0]?.id : undefined),
    allowGeneral: !moduleOnly,
    allowPublish: canGenerateMonth,
    requireModuleMembership: volunteerPortal || moduleOnly,
    managedModuleMemberships: panel.permissions?.manageModuleMemberships,
    onOpen: (id: string, nextModuleId?: string) => {
      if (nextModuleId !== undefined) setModuleFilter(nextModuleId);
      onOpen(id);
    },
  };

  async function publishMonth() {
    if (!actions || !canPublishMonth || !monthDrafts.length || publishing) return;
    setPublishing("month");
    setNotice("");
    setDownloadError("");
    const label = monthLabel.format(new Date(monthFilter + "-15T12:00:00Z"));
    const count = monthDrafts.length === 1 ? "1 escala em rascunho" : `${monthDrafts.length} escalas em rascunho`;
    try {
      if (!(await confirm({
        title: "Publicar escala do mês?",
        subject: `${label} · ${count}`,
        description: "A publicação inclui todas as equipes do mês. As pessoas escaladas recebem o aviso no portal e as vagas sem designação ficam abertas.",
        action: "Publicar mês",
      }))) return;
      const result = await apiPost<{ publishedRosters: number }>(
        `/rosters/by-ministry/${encodeURIComponent(ministryId)}/month/${monthFilter}/publish`, actions.token,
      );
      setNotice(result.publishedRosters === 0 ? "Este mês já está em dia, sem rascunhos para publicar." :
        result.publishedRosters === 1 ? "1 escala do mês publicada." : `${result.publishedRosters} escalas do mês publicadas.`);
      actions.onRefresh();
    } catch (error) {
      setDownloadError(error instanceof ApiRequestError && error.status === 409
        ? "Atualize o mês e revise as designações em conflito antes de publicar." : dasError(error));
    } finally {
      setPublishing("");
    }
  }

  async function exportFile(format: "pdf" | "xlsx", roster?: MinistryEscala) {
    if (!actions || download || (format === "pdf" && !roster)) return;
    setDownload(`${roster?.id ?? "list"}-${format}`);
    setDownloadError("");
    try {
      const file = format === "pdf" && roster
        ? await apiGetBlob("/rosters/" + encodeURIComponent(roster.id) + "/pdf", actions.token)
        : await (await import("../../lib/roster-xlsx")).rosterXlsx(roster ? [roster] : items, ministryName, moduleNames,
          new Map(actions.members.map(member => [member.personId, member.displayName])));
      const title = (roster?.title ?? selectedModule?.name ?? ministryName).replace(/[\\/:*?"<>|]/g, "-");
      const url = URL.createObjectURL(file);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${roster ? "Escala" : "Escalas"} - ${title}.${format}`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
    } catch (error) {
      setDownloadError(dasError(error));
    } finally {
      setDownload("");
    }
  }

  function exportsFor(roster: MinistryEscala) {
    return actions && <>
      <button type="button" className={s.secondary} disabled={Boolean(download)} onClick={() => void exportFile("pdf", roster)}
        aria-label={`Baixar PDF da escala ${roster.title}`}><UIIcon name="download" size={15} /> {download === roster.id + "-pdf" ? "Gerando…" : "PDF"}</button>
      <button type="button" className={s.secondary} disabled={Boolean(download)} onClick={() => void exportFile("xlsx", roster)}
        aria-label={`Baixar Excel da escala ${roster.title}`}><UIIcon name="grid" size={14} /> {download === roster.id + "-xlsx" ? "Gerando…" : "Excel"}</button>
    </>;
  }

  function whatsAppLink(roster: MinistryEscala) {
    return <button type="button" className={s.openCard} onClick={() => {
      const portal = new URL(withBasePath(meuEspacoHref()), window.location.origin).href;
      const when = new Date(roster.serviceAt);
      const team = moduleNames.get(roster.moduleId ?? "") ?? ministryName;
      const text = [
        `*Escala • ${team}*`,
        `${cultTitle(when)} — ${fullDate.format(when)}, às ${hourLabel.format(when)}`,
        "",
        "Abra o Portal do Voluntário para ver sua função e confirmar presença.",
        portal,
      ].join("\n");
      window.open("https://wa.me/?text=" + encodeURIComponent(text), "_blank", "noopener,noreferrer");
    }}>WhatsApp <span aria-hidden="true">↗</span></button>;
  }

  if (tool === "draw" && access && canGenerateMonth) return <MonthlyRosterPreview token={access.token} ministryId={ministryId}
    modules={modules} louvor={louvor} kairos={kairosUi} initialModuleId={selectedModule?.id} initialMonth={monthFilter}
    onRefresh={access.onRefresh} onClose={() => setTool(null)} />;

  const period = monthLabel.format(new Date(monthFilter + "-15T12:00:00Z"));
  const reviewCoverage = selected ? teamCoverage(selected) : null;
  const reviewSlots = reviewCoverage ? reviewCoverage.open + reviewCoverage.pending + reviewCoverage.confirmed : 0;
  const reviewRatio = reviewSlots && reviewCoverage ? Math.round((100 * reviewCoverage.confirmed) / reviewSlots) : 0;
  const openPosition = selected?.positions?.find(position => !position.assignments.some(item => item.status === "PENDING" || item.status === "CONFIRMED"));
  const selectedRules = modules.find(module => module.id === selected?.moduleId)?.rules;
  const dayMarks = new Map<string, { cults: number; escalas: number; open: number }>();
  const byDay = new Map<string, MinistryEscala[]>();
  for (const roster of items) {
    const day = churchDayKey(roster.serviceAt);
    const list = byDay.get(day) ?? [];
    list.push(roster);
    byDay.set(day, list);
  }
  for (const [day, rosters] of byDay) {
    dayMarks.set(day, dayRosterMark(rosters.map(roster => ({ serviceAt: roster.serviceAt, open: teamCoverage(roster).open }))));
  }
  const selectedDay = selected ? churchDayKey(selected.serviceAt) : "";
  const calendarDay = focusDay.startsWith(monthFilter) ? focusDay : selectedDay;
  const calendarRosters = items.filter(roster => churchDayKey(roster.serviceAt) === calendarDay);
  const filtered = Boolean(search.trim() || statusFilter || selectedModule);
  const distribution = rosterDistribution(items, moduleNames, names,
    moduleOnly && !modules.some(module => module.rules?.volunteerIds) ? [] : actions?.members ?? [],
    modules, selectedModule?.id ?? "", moduleOnly);
  const searchTerms = normalizeRosterSearch(search);
  const distributionRows = searchTerms && !selectedModule && !statusFilter
    ? distribution.filter(row => row.entries.length > 0 || normalizeRosterSearch(row.name).includes(searchTerms))
    : distribution;

  function changeMonth(step: number) {
    setMonthFilter(shiftMonth(monthFilter, step));
    setFocusDay("");
    setRecalculate(false);
    if (escalaId) onOpen(undefined);
  }

  function clearFilters() {
    setSearch("");
    setStatusFilter("");
    setModuleFilter("");
  }

  function selectRoster(id: string, positionId?: string) {
    setView("cult");
    setRecalculate(false);
    onOpen(id);
    if (positionId) setPendingPost(positionId);
  }

  function selectLouvorDay(iso: string) {
    setFocusDay(iso);
    const cults = items.filter(roster => churchDayKey(roster.serviceAt) === iso)
      .sort((left, right) => Date.parse(left.serviceAt) - Date.parse(right.serviceAt));
    const next = nextCultOnDay(cults, selected?.id);
    if (next) onOpen(next.id);
  }
  function openStagePosition(positionId: string) {
    if (!selected) return;
    setView("cult");
    onOpen(selected.id);
    setPendingPost(positionId);
  }

  const emptyMessage = <div className={s.empty} role="status">
    <p className={s.emptyText}>{filtered ? "Nenhum culto para os filtros selecionados." : `Nenhuma escala cadastrada para ${period}.`}</p>
    {filtered && <button type="button" className={s.secondary} onClick={clearFilters}>Limpar filtros</button>}
  </div>;

  return <div className={s.showcase} data-louvor={kairosUi ? "true" : undefined}>
    {confirmation}
    <header className={s.monthlyHero}>
      <div className={s.coverBand}>
        <img src={withBasePath(louvor ? "/images/riacho/louvor.webp" : "/images/riacho/comunidade.webp")} alt="" />
        <div className={s.heroHeading}>
          <div><h2>{ministryName}</h2><p>Cultos, funções e publicação do mês.</p></div>
          {shortcut && <a className={s.heroShortcut} href={withBasePath(shortcut.href)}>{shortcut.label}</a>}
        </div>
      </div>
      <div className={s.heroActions} data-roster-toolbar>
        {access && canGenerateMonth && <button type="button" className={s.lime} disabled={Boolean(publishing)}
          onClick={() => setTool(modules.length || louvor || volunteerPortal ? "draw" : "modules")}>
          <UIIcon name="spark" size={17} /> {modules.length || louvor || volunteerPortal ? "Sortear mês" : "Configurar e gerar escala"}
        </button>}
        {access && <div className={s.heroEditor}><RosterEditor key={access.moduleId ?? "general"} {...access} buttonClass={s.secondary} /></div>}
        {access && <button type="button" className={s.secondary} disabled={!items.length || Boolean(download)} onClick={() => void exportFile("xlsx")}>
          <UIIcon name="download" size={16} /> {download === "list-xlsx" ? "Gerando…" : "Exportar"}
        </button>}
        {access && canPublishMonth && <button type="button" className={s.secondary} disabled={Boolean(publishing) || !monthDrafts.length}
          title={!monthDrafts.length ? "Este mês não tem rascunhos com vagas para publicar" : undefined}
          onClick={() => void publishMonth()}>
          <UIIcon name="check" size={17} /> {publishing === "month" ? "Publicando mês…" : "Publicar escala do mês"}
        </button>}
      </div>
    </header>

    {louvor && !modules.length && canEditModules && <div className={s.empty} role="status">
      <strong>Sorteio automático de todo o mês</strong>
      <p>Configure primeiro as funções, os instrumentos, as habilitações e as quantidades por culto. O sorteio deve usar esses critérios, e não uma equipe genérica.</p>
      <button type="button" className={s.secondary} onClick={() => setTool("modules")}>Configurar funções do Louvor</button>
    </div>}
    {kairosUi && !louvor && !modules.length && canEditModules && <div className={s.empty} role="status">
      <strong>Sorteio automático de todo o mês</strong>
      <p>Configure primeiro as equipes, as funções e as quantidades por culto. O sorteio usa esses critérios.</p>
      <button type="button" className={s.secondary} onClick={() => setTool("modules")}>Configurar funções de {ministryName}</button>
    </div>}

    <section className={s.monthlyFilters} aria-label="Filtros de escala">
      <div><span id="month-label">Mês</span>
        <div className={s.monthNavigation} role="group" aria-labelledby="month-label">
          <button type="button" aria-label="Mês anterior" onClick={() => changeMonth(-1)}>‹</button>
          <strong aria-live="polite">{monthLabel.format(new Date(monthFilter + "-15T12:00:00Z"))}</strong>
          <button type="button" aria-label="Próximo mês" onClick={() => changeMonth(1)}>›</button>
        </div>
      </div>
      {modules.length > 0 && <label>Equipe<select value={moduleFilter} onChange={event => setModuleFilter(event.target.value)}>
        <option value="" disabled={moduleOnly && modules.length === 1}>{moduleOnly && modules.length === 1 ? modules[0].name : "Todas as equipes autorizadas"}</option>
        {!(moduleOnly && modules.length === 1) && modules.map(module => <option key={module.id} value={module.id}>{module.name}</option>)}
      </select></label>}
      <label>Situação<select value={statusFilter} onChange={event => setStatusFilter(event.target.value)}>
        <option value="">Todas as situações</option><option value="OPEN">Com vagas abertas</option>
        <option value="PENDING">Aguardando confirmação</option>
        <option value="DRAFT">Rascunhos</option><option value="PUBLISHED">Publicadas</option><option value="CLOSED">Encerradas</option>
      </select></label>
      <label>Buscar<input type="search" value={search} onChange={event => setSearch(event.target.value)}
        placeholder="Pessoa, função ou setor" /></label>
    </section>

    <dl className={s.louvorMetrics} aria-label={`Indicadores de ${ministryName}`}>
      <div><dt>Cultos</dt><dd>{grouped.size}</dd></div>
      <div><dt>Integrantes</dt><dd>{memberCount === null ? "Indisponível" : String(memberCount)}</dd></div>
      <div data-tone={totals.open ? "attention" : undefined}><dt>Vagas abertas</dt><dd>{totals.open}</dd></div>
      <div><dt>Aguardando confirmação</dt><dd>{totals.pending}</dd></div>
      <div><dt>Vagas confirmadas</dt><dd>{totals.confirmed}</dd></div>
    </dl>

    <div className={s.monthlyControls}>
      <div className={s.viewSwitch} role="group" aria-label="Visualização das escalas">
        {([
          ["cult", "Por culto"],
          ["month", "Mês completo"],
          ["calendar", "Calendário"],
          ["people", "Por integrante"],
        ] as const).map(([id, label]) => <button key={id} type="button" aria-pressed={view === id}
          onClick={() => setView(id)}>{label}</button>)}
      </div>
      <div>
        {filtered && <button type="button" className={s.secondary} onClick={clearFilters}>Limpar filtros</button>}
        {access && <>
          {!moduleOnly && <button type="button" className={s.secondary} aria-expanded={tool === "modules"}
            onClick={() => setTool(tool === "modules" ? null : "modules")}><UIIcon name="settings" size={16} /> Módulos e regras</button>}
          <details className={s.rowMenu}><summary>Configurar</summary><div>
            {modules.length > 0 && <button type="button" className={s.secondary} aria-expanded={tool === "capacity"}
              onClick={event => { setTool(tool === "capacity" ? null : "capacity"); event.currentTarget.closest("details")?.removeAttribute("open"); }}>Vagas por culto</button>}
            <button type="button" className={s.secondary} aria-expanded={tool === "availability"}
              onClick={event => { setTool(tool === "availability" ? null : "availability"); event.currentTarget.closest("details")?.removeAttribute("open"); }}>Disponibilidade semanal</button>
          </div></details>
        </>}
      </div>
    </div>
    {access && tool && <section className={s.toolbox} aria-label="Configuração da escala">
      <div className={s.toolboxHeader}>
        <strong>{tool === "modules" ? "Equipes e regras" : tool === "capacity" ? "Vagas por culto" : "Disponibilidade semanal"}</strong>
        <button type="button" className={s.secondary} onClick={() => setTool(null)}>Fechar configuração</button>
      </div>
      {tool === "capacity" && <RosterCapacitySettings token={access.token} ministryId={ministryId} modules={modules}
        initialModuleId={access.moduleId} onSaved={access.onRefresh} />}
      {tool === "modules" && !moduleOnly && <RosterModuleCatalog key={moduleFilter} actions={access}
        modules={modules} initialId={selectedModule?.id} louvor={louvor}
        onRulesSaved={(id, rules) => setUpdatedRules(previous => ({ ...previous, [id]: rules }))} />}
      {tool === "availability" && <RosterRecurringAvailability actions={access} />}
    </section>}
    {downloadError && <p role="alert" className={s.error}>{downloadError}</p>}
    {notice && <p role="status" className={s.empty}>{notice}</p>}

    {view === "cult" && (items.length === 0 ? emptyMessage : <div className={s.louvorStage}>
      <div className={s.cultSidebar}>
        <h3>Cultos do mês <span>{items.length}</span></h3>
        <ul className={s.cultRail} aria-label="Cultos do mês">
          {[...grouped].map(([stamp, rosters]) => rosters.map(roster => {
            const date = new Date(stamp);
            const current = selected?.id === roster.id;
            const coverage = teamCoverage(roster);
            const duplicate = rosters.filter(other => (other.moduleId ?? "") === (roster.moduleId ?? "")).length > 1;
            return <li key={roster.id}>
              <a className={s.cultItem} aria-current={current ? "true" : undefined}
                href={withBasePath(ministryHref(ministryId, "escalas", roster.id))}
                onClick={event => {
                  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                  event.preventDefault();
                  setRecalculate(false);
                  onOpen(roster.id);
                }}>
                <span className={s.cultDate}><time dateTime={roster.serviceAt}>{shortDate.format(date)}</time><strong>{hourLabel.format(date)}</strong></span>
                <span className={s.cultName}>{roster.moduleId ? moduleNames.get(roster.moduleId) ?? roster.title : roster.title}</span>
                {roster.moduleId && roster.title !== moduleNames.get(roster.moduleId) && <span className={s.cultSub}>{roster.title}</span>}
                <span className={s.cultMeta}>
                  <span className={s.status} data-status={roster.status}>{escalaStatusLabel(roster.status)}</span>
                  {coverage.open > 0 && <span className={s.cultOpen}>{coverage.open} {coverage.open === 1 ? "vaga aberta" : "vagas abertas"}</span>}
                </span>
                {duplicate && <span className={s.cultSub}>Há mais de um registro de um módulo neste horário. Nenhum histórico foi ocultado nem apagado.</span>}
              </a>
            </li>;
          }))}
        </ul>
      </div>
      <div className={s.louvorMain} ref={node => { details.current = node; }} tabIndex={-1} id={selected ? "roster-selected" : undefined}>
        {selected && <header>
          <div>
            <p>{moduleNames.get(selected.moduleId ?? "") ?? ministryName}</p>
            <h3>{selected.title}</h3>
            <p>{fullDate.format(new Date(selected.serviceAt))} · {hourLabel.format(new Date(selected.serviceAt))}</p>
          </div>
          <span className={s.status} data-status={selected.status}>{escalaStatusLabel(selected.status)}</span>
        </header>}
        {selected && access && <div className={s.detailActions}>
          {exportsFor(selected)}
          {selected.status === "PUBLISHED" && whatsAppLink(selected)}
        </div>}
        {louvor && selected?.positions && selected.positions.length > 0 && <details className={s.stageDisclosure}>
          <summary>Ver disposição do palco</summary>
          <Rf1Stage positions={selected.positions.map(position => ({
            ...position,
            assignments: position.assignments.map(assignment => ({
              ...assignment,
              personName: assignmentPeople(assignment, names).map(person => person.name).join(" e "),
            })),
          }))} onOpen={openStagePosition} />
        </details>}
        {selected && access ? <RosterActions key={selected.id} {...access} louvor={Boolean(louvor)} unified roster={selected} members={access.members.filter(member => {
          const rosterModule = modules.find(item => item.id === selected.moduleId);
          if (!selected.moduleId) return !moduleOnly;
          return Boolean(rosterModule && rosterModuleContains(rosterModule, member.personId)) ||
            (!access.requireModuleMembership && !rosterModule?.rules?.volunteerIds);
        })} /> : selected ? <RosterReadOnlyPositions roster={selected} names={names} /> :
          <p className={s.empty} role="status">Selecione um culto para ver as funções e os integrantes.</p>}
        {louvor && actions && selected && <RepertoireDesk key={selected.id} rosterId={selected.id} />}
      </div>
      <aside className={s.review} aria-label="Revisão do culto">
        <h3>Revisão do culto</h3>
        {selected && reviewCoverage ? <>
          <p className={s.reviewCount}>{reviewCoverage.confirmed} de {reviewSlots} confirmadas</p>
          <div className={s.coverageTrack} aria-hidden="true"><span style={{ width: reviewRatio + "%" }} /></div>
          <dl className={s.reviewDetails}>
            <div><dt>Vagas abertas</dt><dd>{reviewCoverage.open}</dd></div>
            <div><dt>A confirmar</dt><dd>{reviewCoverage.pending}</dd></div>
            <div><dt>Confirmadas</dt><dd>{reviewCoverage.confirmed}</dd></div>
          </dl>
          {openPosition && access && selected.status !== "CLOSED" && <button type="button" className={s.secondary}
            onClick={() => openStagePosition(openPosition.id)}>Preencher primeira vaga aberta</button>}
          {selectedRules && <div className={s.ruleSummary}>
            <h4>Regras da equipe</h4>
            {typeof selectedRules.minIntervalDays === "number" && <p>Intervalo mínimo: {selectedRules.minIntervalDays} {selectedRules.minIntervalDays === 1 ? "dia" : "dias"}</p>}
            {typeof selectedRules.maxMonthlyAssignments === "number" && <p>Limite mensal: {selectedRules.maxMonthlyAssignments} por integrante</p>}
          </div>}
          {access && selected.status === "DRAFT" && <button type="button" className={s.secondary} aria-expanded={recalculate} onClick={() => setRecalculate(value => !value)}>Recalcular</button>}
          {recalculate && access && selected.status === "DRAFT" && <RosterPreviewPanel key={selected.id} token={access.token} rosterId={selected.id} onApplied={access.onRefresh} />}
          {items.filter(roster => roster.id !== selected.id && Date.parse(roster.serviceAt) === Date.parse(selected.serviceAt)).length > 0 &&
            <div className={s.sameService}>
              <h4>Outras equipes neste horário</h4>
              {items.filter(roster => roster.id !== selected.id && Date.parse(roster.serviceAt) === Date.parse(selected.serviceAt)).map(roster =>
                <button key={roster.id} type="button" className={s.secondary} onClick={() => selectRoster(roster.id)}>
                  {moduleNames.get(roster.moduleId ?? "") ?? roster.title}
                </button>)}
            </div>}
        </> : <p>Nenhum culto selecionado.</p>}
      </aside>
    </div>)}

    {view === "month" && (items.length === 0 ? emptyMessage :
      <RosterMonthTable rosters={items} moduleNames={moduleNames} names={names} onOpen={selectRoster} />)}

    {view === "calendar" && <div className={s.calendarLayout}>
      <section className={s.calendarPanel} aria-label="Calendário do mês">
        <Rf1MonthCalendar month={monthFilter} marks={dayMarks} selectedDay={calendarDay} onSelectDay={selectLouvorDay} />
        <p className={s.calendarLegend}>Os pontos marcam os dias com escalas. A cor marrom indica vagas abertas.</p>
      </section>
      <section className={s.calendarPanel} aria-label="Escalas do dia selecionado">
        <h3 className={s.calendarTitle}>{calendarDay ? fullDate.format(new Date(calendarDay + "T12:00:00Z")) : "Selecione um dia"}</h3>
        {calendarRosters.length === 0 && <p className={s.empty} role="status">Não há escalas para o dia selecionado.</p>}
        {calendarRosters.map(roster => <article key={roster.id} className={s.calendarRoster}>
          <header>
            <div><strong>{hourLabel.format(new Date(roster.serviceAt))} · {roster.title}</strong>
              <p>{moduleNames.get(roster.moduleId ?? "") ?? ministryName} · {escalaStatusLabel(roster.status)}</p></div>
            <button type="button" className={s.secondary} onClick={() => selectRoster(roster.id)}>Abrir culto</button>
          </header>
          {roster.positions?.length ? <ul className={s.calendarPositions}>{roster.positions.map(position =>
            <li key={position.id}><strong>{position.label}</strong>
              <RosterPositionSummary position={position} names={names} onOpen={() => selectRoster(roster.id, position.id)} />
            </li>)}</ul> : <p>{roster.functions.join(" · ") || "Nenhuma função cadastrada neste culto."}</p>}
        </article>)}
      </section>
    </div>}

    {view === "people" && <RosterDistribution rows={distributionRows} onOpen={selectRoster} />}

    {access && canPublishMonth && <div className={s.stickyBar}>
      <span className={s.publishSummary}>{monthDrafts.length === 0 ? "Nenhum rascunho para publicar neste mês" :
        `${monthDrafts.length} ${monthDrafts.length === 1 ? "rascunho" : "rascunhos"} para publicar neste mês`}</span>
      <button type="button" className={s.secondary} onClick={() => setTool(modules.length || louvor || volunteerPortal ? "draw" : "modules")}>Revisar e salvar rascunho</button>
      <button type="button" className={s.lime} disabled={Boolean(publishing) || !monthDrafts.length}
        title={!monthDrafts.length ? "Este mês não tem rascunhos com vagas para publicar" : undefined}
        onClick={() => void publishMonth()}>
        <UIIcon name="check" size={17} /> {publishing === "month" ? "Publicando mês…" : "Publicar mês"}
      </button>
    </div>}
  </div>;
}
