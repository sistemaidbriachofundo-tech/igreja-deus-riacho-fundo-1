"use client";

import { useEffect, useMemo, useState } from "react";
import {
  WEEKDAYS,
  agendaSearch,
  buildMonthGrid,
  eventStatusLabel,
  eventDayKey,
  filterAgenda,
  formatAgendaWhen,
  initialMonth,
  monthTitle,
  readAgendaMonth,
  resolveAgendaMonth,
  shiftMonth,
  type AgendaItem,
} from "./calendar";
import { UIIcon } from "../ui/UIIcon";
import ui from "../ui/ui.module.css";
import { WorkspaceSearch } from "../ui/WorkspaceSearch";
import s from "./event-management.module.css";

type Mode = "calendario" | "lista";

export function EventAgenda({
  events,
  selectedId,
  onChoose,
  today,
}: {
  events: AgendaItem[];
  selectedId: string;
  onChoose: (id: string) => void;
  today?: Date;
}) {
  const [mode, setMode] = useState<Mode>("lista");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [month, setMonth] = useState(() => initialMonth(events, today));
  const [allMonths, setAllMonths] = useState(false);
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [showAllCalendar, setShowAllCalendar] = useState(false);
  const [catalogPage, setCatalogPage] = useState(1);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const stored = readAgendaMonth(window.location.search);
    const resolved = resolveAgendaMonth(events, stored, today ?? new Date());
    setMonth(resolved.month);
    setAllMonths(resolved.allMonths);
  }, [events, today]);

  function remember(next: string | "all") {
    if (typeof window === "undefined") return;
    const search = agendaSearch(window.location.search, next);
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${search}${window.location.hash}`);
  }

  function moveMonth(delta: number) {
    setMonth(current => {
      const next = shiftMonth(current, delta);
      remember(next);
      return next;
    });
    setAllMonths(false);
    setSelectedDay(null);
    setShowAllCalendar(false);
  }
  const monthFilter = mode === "lista" && allMonths ? undefined : month;
  const visible = useMemo(
    () => filterAgenda(events, { query, status, month: monthFilter }),
    [events, query, status, monthFilter],
  );
  const cells = useMemo(() => buildMonthGrid(month, visible), [month, visible]);
  const weeks = Array.from({ length: cells.length / 7 }, (_, index) => cells.slice(index * 7, index * 7 + 7));
  const dayResults = mode === "calendario" && selectedDay
    ? visible.filter(event => eventDayKey(event.startsAt) === selectedDay)
    : visible;
  const catalogPages = Math.max(1, Math.ceil(dayResults.length / 8));
  const page = Math.min(catalogPage, catalogPages);
  useEffect(() => { setCatalogPage(1); }, [query, status, month, allMonths, mode, selectedDay]);
  const results = mode === "lista" ? dayResults.slice((page - 1) * 8, page * 8) : !selectedDay && !showAllCalendar ? dayResults.slice(0, 5) : dayResults;

  return (
    <div className={s.agenda}>
      <div className={s.calendarControls}>
        {monthFilter && <div className={s.monthNav} role="group" aria-label="Mês da agenda">
          <button type="button" className={ui.workspaceQuiet} aria-label="Mês anterior" onClick={() => moveMonth(-1)}>
            <span className={s.previousArrow}><UIIcon name="chevron" size={19} /></span>
          </button>
          <strong aria-live="polite">{monthTitle(month)}</strong>
          <button type="button" className={ui.workspaceQuiet} aria-label="Próximo mês" onClick={() => moveMonth(1)}>
            <UIIcon name="chevron" size={19} />
          </button>
        </div>}
        <div className={`${ui.workspaceChoices} ${s.viewToggle}`} role="group" aria-label="Formato da agenda">
          <button type="button" aria-pressed={mode === "calendario"} onClick={() => { setMode("calendario"); setSelectedDay(null); }}>
            <UIIcon name="calendar" size={17} /> Calendário
          </button>
          <button type="button" aria-pressed={mode === "lista"} onClick={() => { setMode("lista"); setSelectedDay(null); }}>
            <UIIcon name="book" size={17} /> Catálogo
          </button>
        </div>
      </div>
      <div className={s.toolbar}>
        <WorkspaceSearch value={query} onChange={event => { setQuery(event.target.value); setSelectedDay(null); }}
          placeholder="Buscar evento" aria-label="Buscar" />
        <label className={s.agendaStatus}>
          <UIIcon name="filter" size={17} />
          <select aria-label="Situação" value={status} onChange={(event) => { setStatus(event.target.value); setSelectedDay(null); }}>
            <option value="">Todas as situações</option>
            <option value="DRAFT">Rascunho</option>
            <option value="PUBLISHED">Publicado</option>
            <option value="CANCELLED">Cancelado</option>
            <option value="ARCHIVED">Arquivado</option>
          </select>
        </label>
      </div>
      {mode === "lista" && (
        <label className={s.checkline}>
          <input type="checkbox" checked={allMonths} onChange={(event) => {
            const checked = event.target.checked;
            setAllMonths(checked);
            remember(checked ? "all" : month);
          }} />
          <span>Mostrar todos os meses</span>
        </label>
      )}
      {events.length === 0 && <p>Nenhum evento nesta agenda.</p>}
      {events.length > 0 && visible.length === 0 && <p>Nenhum evento com esses filtros.</p>}
      {mode === "calendario" && (
        <table className={s.calendar} aria-label={`Calendário de ${monthTitle(month)}`}>
          <thead>
            <tr>{WEEKDAYS.map((day) => <th className={s.weekday} key={day} scope="col">{day}</th>)}</tr>
          </thead>
          <tbody>
            {weeks.map((week) => (
              <tr key={week[0].date}>
                {week.map((cell) => (
                  <td className={cell.inMonth ? s.day : s.dayOutside} key={cell.date}>
                    <button
                      type="button"
                      className={s.calendarDayButton}
                      disabled={cell.events.length === 0}
                      aria-pressed={selectedDay === cell.date}
                      aria-label={`${cell.day} de ${monthTitle(month)} · ${cell.events.length} ${cell.events.length === 1 ? "evento" : "eventos"}`}
                      onClick={() => { setSelectedDay(current => current === cell.date ? null : cell.date); setShowAllCalendar(false); }}
                    >
                      <time dateTime={cell.date}>{cell.day}</time>
                      {cell.events.length > 0 && <span className={s.eventCount} aria-hidden="true">{cell.events.length}</span>}
                      {cell.events.length>0 && <span className={s.calendarTitle} aria-hidden="true">{cell.events[0].name}</span>}
                    </button>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {visible.length > 0 && <div className={s.agendaResults}>
        <div className={s.agendaResultsHead}>
          <h3>{selectedDay && mode === "calendario" ? "Eventos do dia" : "Eventos"}</h3>
          <span role="status">{dayResults.length} {dayResults.length === 1 ? "evento encontrado" : "eventos encontrados"}</span>
        </div>
        <ul className={s.agendaList} data-catalog="true">
        {results.map((event) => (
          <li className={s.agendaRow} key={event.id} data-selected={selectedId === event.id}>
            <div className={s.eventPoster} data-status={event.status}>
              {event.imageUrl && <img src={event.imageUrl} alt="" loading="lazy" />}
              <div className={s.posterOverlay}><span>IGREJA DE DEUS · RIACHO FUNDO I</span><strong>{event.name || "Evento"}</strong><time dateTime={event.startsAt}>{formatAgendaWhen(event.startsAt)}</time></div>
            </div>
            <div className={s.agendaIdentity}>
              {event.locationText && <small>{event.locationText}</small>}
              <span className={s.agendaTag} data-status={event.status}>{eventStatusLabel(event.status)}</span>
            </div>
            <button type="button" className={ui.workspaceQuiet} aria-pressed={selectedId === event.id} aria-label={`${selectedId === event.id ? "Selecionado" : "Abrir"}: ${event.name || "Evento"}`} onClick={() => onChoose(event.id)}>
              {selectedId === event.id ? "Selecionado" : "Abrir"}
              <UIIcon name={selectedId === event.id ? "check" : "chevron"} size={16} />
            </button>
          </li>
        ))}
        </ul>
        {mode === "lista" && catalogPages > 1 && <nav className={s.catalogPaging} aria-label="Páginas do catálogo de eventos">
           <button type="button" className={ui.workspaceSecondary} disabled={page===1} onClick={()=>setCatalogPage(page-1)}>Anterior</button>
           <span role="status">{(page-1)*8+1}–{Math.min(page*8,dayResults.length)} de {dayResults.length} eventos · {page}/{catalogPages}</span>
           <button type="button" className={ui.workspaceSecondary} disabled={page===catalogPages} onClick={()=>setCatalogPage(page+1)}>Próxima</button>
         </nav>}
         {mode === "calendario" && !selectedDay && visible.length > 5 && !showAllCalendar &&
          <button className={s.moreCalendarEvents} type="button" onClick={() => setShowAllCalendar(true)}>Ver todos os {visible.length} eventos deste mês</button>}
        {mode === "calendario" && selectedDay &&
          <button className={s.moreCalendarEvents} type="button" onClick={() => setSelectedDay(null)}>Ver eventos do mês inteiro</button>}
      </div>}
    </div>
  );
}
