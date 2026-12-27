"use client";

import type { EscalaPosition, MinistryEscala } from "../../lib/ministry-presentation";
import { rosterPositionSummary } from "../../lib/ministry-presentation";
import { escalaStatusLabel } from "../../lib/ministry-view";
import {
  activeRosterAssignments, assignmentPeople, normalizeRosterSearch, rosterFunctionColumns, rosterLocation,
  type rosterDistribution,
} from "../../lib/roster-overview";
import { assignmentStatusLabel } from "../../lib/serving-rosters";
import s from "./roster-overview.module.css";

const shortDate = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo", weekday: "short", day: "2-digit", month: "2-digit",
});
const clock = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

export function RosterPositionSummary({ position, names, onOpen }: {
  position: EscalaPosition;
  names: ReadonlyMap<string, string>;
  onOpen?: () => void;
}) {
  const active = activeRosterAssignments(position);
  const location = rosterLocation(position);
  const declined = position.assignments.some(item => item.status === "DECLINED");
  const content = <>
    {active.length ? active.flatMap(assignment => assignmentPeople(assignment, names).map(person => (
      <span className={s.person} key={`${assignment.id}:${person.id}`}>
        <strong>{person.name}</strong>
        <small className={s.response} data-status={person.status}>{assignmentStatusLabel[person.status]}</small>
      </span>
    ))) : <span className={s.vacant}>{declined ? "Vaga aberta após recusa" : "Vaga aberta"}</span>}
    {location && <small className={s.location}>{location}</small>}
  </>;
  return onOpen
    ? <button type="button" className={s.cellButton} data-open={!active.length || undefined} onClick={onOpen}
        aria-label={`Abrir ${position.label}: ${active.length ? active.flatMap(a => assignmentPeople(a, names).map(p => p.name)).join(", ") : "vaga aberta"}`}>
        {content}
      </button>
    : <div className={s.cellContent} data-open={!active.length || undefined}>{content}</div>;
}

export function RosterMonthTable({ rosters, moduleNames, names, onOpen }: {
  rosters: readonly MinistryEscala[];
  moduleNames: ReadonlyMap<string, string>;
  names: ReadonlyMap<string, string>;
  onOpen: (rosterId: string, positionId?: string) => void;
}) {
  const columns = rosterFunctionColumns(rosters);
  return <section className={s.panel} aria-label="Escala mensal consolidada">
    <header className={s.heading}>
      <div><h3>Mês completo</h3><p>Cada linha é uma escala. Selecione um nome ou uma vaga para abrir o culto.</p></div>
      <ul className={s.legend} aria-label="Legenda">
        <li><span className={s.response} data-status="CONFIRMED">Confirmada</span></li>
        <li><span className={s.response} data-status="PENDING">A confirmar</span></li>
        <li><span className={s.vacant}>Vaga aberta</span></li>
      </ul>
    </header>
    {!rosters.length ? <p className={s.empty} role="status">Nenhum culto para os filtros selecionados.</p> : <>
      <div className={s.scroll} role="region" aria-label="Tabela mensal de escalas" tabIndex={0}>
        <table className={s.table}>
          <thead><tr>
            <th scope="col">Culto e equipe</th>
            {columns.map(column => <th scope="col" key={column.key}>{column.label}</th>)}
          </tr></thead>
          <tbody>{rosters.map(roster => {
            const coverage = rosterPositionSummary(roster.positions ?? []);
            return <tr key={roster.id}>
              <th scope="row">
                <button type="button" className={s.cultButton} onClick={() => onOpen(roster.id)}>
                  <time dateTime={roster.serviceAt}>{shortDate.format(new Date(roster.serviceAt))} · {clock.format(new Date(roster.serviceAt))}</time>
                  <strong>{roster.title}</strong>
                </button>
                <span className={s.meta}>{moduleNames.get(roster.moduleId ?? "") ?? "Geral"}</span>
                <span className={s.meta}>{escalaStatusLabel(roster.status)}{coverage.open > 0 ? ` · ${coverage.open} ${coverage.open === 1 ? "vaga aberta" : "vagas abertas"}` : ""}</span>
              </th>
              {columns.map(column => {
                const positions = (roster.positions ?? []).filter(position => normalizeRosterSearch(position.label) === column.key);
                return <td key={column.key}>
                  {positions.length ? <div className={s.stack}>{positions.map(position =>
                    <RosterPositionSummary key={position.id} position={position} names={names}
                      onOpen={() => onOpen(roster.id, position.id)} />)}</div>
                    : <span className={s.absent} aria-label="Função não prevista neste culto">—</span>}
                </td>;
              })}
            </tr>;
          })}</tbody>
        </table>
      </div>
      <div className={s.mobileCards}>
        {rosters.map(roster => <article key={roster.id} className={s.mobileCard}>
          <button type="button" className={s.cultButton} onClick={() => onOpen(roster.id)}>
            <time dateTime={roster.serviceAt}>{shortDate.format(new Date(roster.serviceAt))} · {clock.format(new Date(roster.serviceAt))}</time>
            <strong>{roster.title}</strong>
          </button>
          <p className={s.meta}>{moduleNames.get(roster.moduleId ?? "") ?? "Geral"} · {escalaStatusLabel(roster.status)}</p>
          <RosterReadOnlyPositions roster={roster} names={names} onOpen={positionId => onOpen(roster.id, positionId)} />
        </article>)}
      </div>
    </>}
  </section>;
}

export function RosterReadOnlyPositions({ roster, names, onOpen }: {
  roster: MinistryEscala;
  names: ReadonlyMap<string, string>;
  onOpen?: (positionId: string) => void;
}) {
  if (!roster.positions?.length) {
    return <p className={s.empty}>{roster.functions.length ? roster.functions.join(" · ") : "Nenhuma função cadastrada neste culto."}</p>;
  }
  return <ul className={s.positionList}>{roster.positions.map(position => <li key={position.id}>
    <strong className={s.role}>{position.label}</strong>
    <RosterPositionSummary position={position} names={names} onOpen={onOpen ? () => onOpen(position.id) : undefined} />
  </li>)}</ul>;
}

export function RosterDistribution({ rows, onOpen }: {
  rows: ReturnType<typeof rosterDistribution>;
  onOpen: (rosterId: string) => void;
}) {
  const assigned = rows.filter(row => row.entries.length > 0).length;
  return <section className={s.panel} aria-label="Distribuição por integrante">
    <header className={s.heading}>
      <div><h3>Distribuição por integrante</h3>
        <p>{assigned} {assigned === 1 ? "integrante escalado" : "integrantes escalados"} nas escalas filtradas. Os números ajudam a equilibrar o rodízio do mês.</p>
      </div>
    </header>
    {!rows.length ? <p className={s.empty} role="status">Nenhum integrante para os filtros selecionados.</p> :
      <ul className={s.distribution}>{rows.map(row => <li key={row.id}>
        <div className={s.distributionName}>
          <strong>{row.name}</strong>
          <span>{row.entries.length ? `${row.entries.length} ${row.entries.length === 1 ? "designação" : "designações"}` : "Sem escala"}</span>
        </div>
        {row.entries.length > 0 && <ul className={s.entries}>{row.entries.map((entry, index) => <li key={`${entry.rosterId}:${index}`}>
          <button type="button" className={s.cellButton} onClick={() => onOpen(entry.rosterId)}>
            <time dateTime={entry.serviceAt}>{shortDate.format(new Date(entry.serviceAt))} · {clock.format(new Date(entry.serviceAt))}</time>
            <strong>{entry.role}</strong>
            <small className={s.location}>{entry.team} · {escalaStatusLabel(entry.rosterStatus)}</small>
            <small className={s.response} data-status={entry.status}>{assignmentStatusLabel[entry.status as keyof typeof assignmentStatusLabel]}</small>
          </button>
        </li>)}</ul>}
      </li>)}</ul>}
  </section>;
}
