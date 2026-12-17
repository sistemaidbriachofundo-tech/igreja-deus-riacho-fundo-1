"use client";

import type { ReactNode } from "react";
import s from "../hml-phase-one.module.css";

/** Busca e lista ficam antes dos filtros avançados, que começam recolhidos. */
export function PeopleDirectoryFrame({
  heading,
  search,
  activeFilters,
  list,
  advanced,
  advancedOpen,
  onAdvancedToggle,
  lookup,
  busy = false,
  marker = "",
}: {
  heading: ReactNode;
  search: ReactNode;
  activeFilters?: ReactNode;
  list: ReactNode;
  advanced: ReactNode;
  advancedOpen: boolean;
  onAdvancedToggle: (open: boolean) => void;
  lookup?: ReactNode;
  busy?: boolean;
  marker?: string;
}) {
  return (
    <section className={`${s.panel} ${s.directoryPanel}`} data-people-directory="" aria-busy={busy}>
      <div className={s.panelHeading}>
        {heading}
        {search}
      </div>
      {activeFilters}
      <div data-people-results="">{list}</div>
      <details
        className={s.advancedFilters}
        data-advanced-filters={marker}
        open={advancedOpen}
        onToggle={event => onAdvancedToggle(event.currentTarget.open)}
      >
        <summary>Filtros avançados</summary>
        <div className={s.advancedFiltersBody}>{advanced}</div>
      </details>
      {lookup}
    </section>
  );
}
