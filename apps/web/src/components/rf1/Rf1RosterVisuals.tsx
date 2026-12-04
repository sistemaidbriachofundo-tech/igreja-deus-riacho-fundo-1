"use client";

import { monthGrid, seatsByBand, stageSeats, type StageSeat } from "../../lib/rf1-layout";
import s from "./rf1-roster.module.css";

const WEEKDAY = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];

export function Rf1MonthCalendar({
  month,
  marks,
  selectedDay,
  onSelectDay,
}: {
  month: string;
  marks: ReadonlyMap<string, { cults: number; open: number }>;
  selectedDay?: string;
  onSelectDay: (iso: string) => void;
}) {
  const weeks = monthGrid(month);
  return <div className={s.calendar} data-month-calendar={month}>
    <div className={s.weekdays} aria-hidden="true">{WEEKDAY.map(label => <span key={label}>{label}</span>)}</div>
    {weeks.map(week => <div className={s.week} key={week.map(cell => cell.iso ?? "x").join("")} role="row">
      {week.map((cell, index) => cell.iso ? (
        <button key={cell.iso} type="button" className={s.day} aria-pressed={selectedDay === cell.iso}
          aria-label={`${cell.date}${marks.get(cell.iso) ? `, ${marks.get(cell.iso)?.cults} culto(s)` : ""}`}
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
      <Instrument band={seat.band} />
      <strong>{seat.label}</strong>
      <span>{seat.open ? "Vaga em aberto" : seat.names.join(" · ")}</span>
    </button>)}
  </div>;
}

function Instrument({ band }: { band: StageSeat["band"] }) {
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
