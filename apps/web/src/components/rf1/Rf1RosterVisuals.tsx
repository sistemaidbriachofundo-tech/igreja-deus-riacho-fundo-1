"use client";

import { monthGrid, nextCultOnDay, seatsByBand, stageSeats, dayRosterLabel, type StageSeat } from "../../lib/rf1-layout";
import s from "./rf1-roster.module.css";

const WEEKDAY = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];

export function Rf1MonthCalendar({
  month,
  marks,
  selectedDay,
  onSelectDay,
}: {
  month: string;
  marks: ReadonlyMap<string, { cults: number; escalas?: number; open: number }>;
  selectedDay?: string;
  onSelectDay: (iso: string) => void;
}) {
  const weeks = monthGrid(month);
  return <div className={s.calendar} data-month-calendar={month}>
    <div className={s.weekdays} aria-hidden="true">{WEEKDAY.map(label => <span key={label}>{label}</span>)}</div>
    {weeks.map(week => <div className={s.week} key={week.map(cell => cell.iso ?? "x").join("")} role="row">
      {week.map((cell, index) => cell.iso ? (
        <button key={cell.iso} type="button" className={s.day} aria-pressed={selectedDay === cell.iso}
          aria-label={`${cell.date}${marks.get(cell.iso) ? `, ${dayRosterLabel({ cults: marks.get(cell.iso)!.cults, escalas: marks.get(cell.iso)!.escalas ?? marks.get(cell.iso)!.cults })}` : ""}`}
          onClick={() => onSelectDay(cell.iso!)}>
          <span>{cell.date}</span>
          {marks.has(cell.iso) && <i data-open={marks.get(cell.iso)!.open > 0 ? "true" : "false"} />}
        </button>
      ) : <span key={`empty-${index}`} className={s.dayEmpty} />)}
    </div>)}
  </div>;
}

function Band({ name, seats, onOpen }: { name: string; seats: StageSeat[]; onOpen: (seat: StageSeat) => void }) {
  if (seats.length === 0) return null;
  return <div className={s.band} data-band={name} role="group" aria-label={name === "front" ? "Frente" : name === "side" ? "Vocais" : name === "back" ? "Músicos" : "Demais posições"}>
    {seats.map(seat => <button key={seat.id} type="button" className={s.seat} data-open={seat.open ? "true" : "false"} onClick={() => onOpen(seat)}>
      <Instrument band={seat.band} label={seat.label} />
      <strong>{seat.label}</strong>
      <span>{seat.open ? "Vaga em aberto" : seat.names.join(" · ")}</span>
    </button>)}
  </div>;
}

function Instrument({ band, label }: { band: StageSeat["band"]; label: string }) {
  const key = label.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const drum = key.includes("bateria");
  const keys = key.includes("teclado");
  const strings = /guitarra|violao|baixo/.test(key);
  if (drum || keys || strings) return <svg className={s.instrument} viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{drum ? <><circle cx="16" cy="19" r="7"/><ellipse cx="6" cy="10" rx="4" ry="2"/><ellipse cx="26" cy="10" rx="4" ry="2"/><path d="M6 12v12m20-12v12M12 26l-2 3m10-3 2 3M12 8h8v4h-8z"/></> : keys ? <><rect x="3" y="8" width="26" height="16" rx="2"/><path d="M8 9v14m5-14v14m6-14v14m5-14v14M10 9v7m6-7v7m6-7v7"/></> : <><path d="m18 12 8-8 3 3-8 8-2 5c-1 5-7 8-11 5-4-3-3-9 1-12l5-1 4 0z"/><circle cx="13" cy="19" r="2"/><path d="m13 19 14-13"/></>}</svg>;
  return <svg className={s.instrument} viewBox="0 0 32 32" aria-hidden="true">
    {band === "front" && <path d="M16 6a5 5 0 1 1 0 10 5 5 0 0 1 0-10Zm-7 16c1.2-3 3.6-4.5 7-4.5S21.8 19 23 22" fill="none" stroke="currentColor" strokeWidth="1.6" />}
    {band === "side" && <path d="M8 20c2-6 4-9 8-9s6 3 8 9M12 12h8" fill="none" stroke="currentColor" strokeWidth="1.6" />}
    {band === "back" && <path d="M10 22V10h4l8-3v15l-8-2h-4" fill="none" stroke="currentColor" strokeWidth="1.6" />}
    {band === "other" && <circle cx="16" cy="16" r="6" fill="none" stroke="currentColor" strokeWidth="1.6" />}
  </svg>;
}

export function Rf1Stage({ positions, onOpen }: {
  positions: readonly { id: string; label: string; assignments: readonly { personName: string; status: string }[] }[];
  onOpen: (positionId: string) => void;
}) {
  const grouped = seatsByBand(stageSeats(positions));
  if (positions.length === 0) return null;
  return <div className={s.stage} data-stage-formation="louvor">
    <Band name="back" seats={grouped.back} onOpen={seat => onOpen(seat.id)} />
    <Band name="side" seats={grouped.side} onOpen={seat => onOpen(seat.id)} />
    <Band name="front" seats={grouped.front} onOpen={seat => onOpen(seat.id)} />
    <Band name="other" seats={grouped.other} onOpen={seat => onOpen(seat.id)} />
  </div>;
}
