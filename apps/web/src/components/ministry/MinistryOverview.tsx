"use client";

import { useEffect, useState, type FormEvent } from "react";
import { WorkspaceSearch } from "../ui/WorkspaceSearch";
import { apiGet, apiPost } from "../../lib/api";
import { presentMembership, readMinistries, type FormalMember, type MinistryOption } from "../../lib/ministry-desk";
import { readScopedEscalas, type MinistryEscala } from "../../lib/ministry-presentation";
import { ministryHref, ministryPanelTitle } from "../../lib/ministry-view";
import { ReportBars, ReportDashboard } from "../ReportDashboard";
import { AppNavLink } from "../AppShell";
import { UIIcon } from "../ui/UIIcon";
import ui from "../ui/ui.module.css";
import s from "./ministry-home.module.css";
import { Alert } from "../ui/Alert";
import { PageHeader } from "../ui/PageHeader";
import { ministryLeaderSummary } from "../../lib/ministry-leader-summary";

type TeamRow = {
  ministry: MinistryOption;
  people: FormalMember[] | null;
  schedules: MinistryEscala[] | null;
};

async function loadOverview(token: string, signal: AbortSignal): Promise<TeamRow[]> {
  const ministries = readMinistries(await apiGet("/ministries", token));
  const rows: TeamRow[] = [];
  for (let index = 0; index < ministries.length && !signal.aborted; index += 4) {
    const batch = await Promise.all(ministries.slice(index, index + 4).map(async (ministry) => {
      const id = encodeURIComponent(ministry.id);
      const [people, schedules] = await Promise.allSettled([
        apiGet(`/ministry-scope/${id}/formal-memberships`, token),
        apiGet(`/rosters/by-ministry/${id}`, token),
      ]);
      const membership = people.status === "fulfilled" ? presentMembership(200, people.value) : null;
      return {
        ministry,
        people: membership?.kind === "ready" ? membership.members.filter(member => member.status !== "ENCERRADO") : null,
        schedules: schedules.status === "fulfilled" ? readScopedEscalas(schedules.value, ministry.id) : null,
      };
    }));
    rows.push(...batch);
  }
  return rows;
}

export function MinistryOverview({ token }: { token: string }) {
  const [rows, setRows] = useState<TeamRow[] | null>(null);
  const [error, setError] = useState(false);
  const [query, setQuery] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [createName, setCreateName] = useState("");
  const [createSlug, setCreateSlug] = useState("");
  const [createLeader, setCreateLeader] = useState("");
  const [createBusy, setCreateBusy] = useState(false);
  const [createNotice, setCreateNotice] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    setRows(null);
    setError(false);
    void loadOverview(token, controller.signal).then(result => {
      if (!controller.signal.aborted) setRows(result);
    }).catch(() => {
      if (!controller.signal.aborted) setError(true);
    });
    return () => controller.abort();
  }, [token, attempt]);

  const peopleComplete = rows !== null && rows.every(row => row.people !== null);
  const schedulesComplete = rows !== null && rows.every(row => row.schedules !== null);
  const partial = rows !== null && (!peopleComplete || !schedulesComplete);
  const search = query.trim().toLocaleLowerCase("pt-BR");
  const filteredRows = rows?.filter(({ ministry }) =>
    ministryPanelTitle(ministry).toLocaleLowerCase("pt-BR").includes(search));
  const totals = [
    { label: "Ministérios", value: rows?.length, icon: "layers" },
    { label: "Pessoas nas equipes", value: peopleComplete ? new Set(rows.flatMap(row => row.people?.map(person => person.personId) ?? [])).size : null, icon: "people" },
    { label: "Escalas publicadas", value: schedulesComplete ? rows.reduce((total, row) => total + (row.schedules?.filter(schedule => schedule.status === "PUBLISHED").length ?? 0), 0) : null, icon: "calendar" },
  ] as const;
  return (
    <div className={s.directory}>
      <PageHeader appearance="workspace" heading="h1" title="Todos os ministérios"
        description="Acompanhe equipes, lideranças e escalas da congregação." />
      <form className={s.createMinistry} onSubmit={(event: FormEvent) => {
        event.preventDefault();
        const name = createName.trim();
        const slug = (createSlug.trim() || name).toLocaleLowerCase("pt-BR")
          .normalize("NFD").replace(/\p{Diacritic}/gu, "")
          .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
        if (!name || !slug) {
          setCreateNotice("Informe o nome do ministério.");
          return;
        }
        setCreateBusy(true);
        setCreateNotice("");
        void apiPost("/ministries", token, {
          name,
          slug,
          ...(createLeader.trim() ? { leaderPersonId: createLeader.trim() } : {}),
        }).then(() => {
          setCreateName("");
          setCreateSlug("");
          setCreateLeader("");
          setCreateNotice("Ministério criado.");
          setAttempt(value => value + 1);
        }).catch(() => setCreateNotice("Não foi possível criar o ministério."))
          .finally(() => setCreateBusy(false));
      }}>
        <h2>Criar ministério</h2>
        <label>Nome<input value={createName} onChange={event => setCreateName(event.target.value)} required maxLength={120} /></label>
        <label>Identificador<input value={createSlug} onChange={event => setCreateSlug(event.target.value)} maxLength={80} placeholder="gerado a partir do nome" /></label>
        <label>Líder (opcional)<input value={createLeader} onChange={event => setCreateLeader(event.target.value)} maxLength={80} placeholder="Código da pessoa" /></label>
        <button type="submit" disabled={createBusy}>{createBusy ? "Criando…" : "Criar ministério"}</button>
        {createNotice && <p role="status">{createNotice}</p>}
      </form>
      {error ? <Alert appearance="workspace" tone="danger" title="Não foi possível consultar os ministérios.">
        <button type="button" onClick={() => setAttempt(value => value + 1)}>Tentar novamente</button>
      </Alert> : (
        <>
          <dl className={s.directoryTotals} aria-label="Indicadores dos ministérios">
            {totals.map(metric => <div key={metric.label}>
              <dt><UIIcon name={metric.icon} size={16} />{metric.label}</dt>
              <dd>{metric.value ?? "—"}</dd>
            </div>)}
          </dl>
          {partial && <Alert appearance="workspace" tone="warning" title="Alguns dados de equipes ou escalas estão indisponíveis." />}
          {rows === null && <p className={s.note} role="status">Consultando ministérios…</p>}
          {rows?.length === 0 && <p className={s.note}>Nenhum ministério disponível.</p>}
          {rows && rows.length > 0 && <>
            <div className={s.directoryToolbar}>
              <div className={s.directoryHeading}><h2>Equipes da congregação</h2><p>Selecione um ministério para acompanhar a equipe e as programações.</p></div>
              <WorkspaceSearch value={query} onChange={event => setQuery(event.target.value)}
                placeholder="Buscar ministério" aria-label="Buscar ministério" />
            </div>
            {filteredRows?.length === 0 && <p className={s.note} role="status">Nenhum ministério corresponde à busca.</p>}
            <ul className={s.directoryList} aria-label="Ministérios da congregação">
              {filteredRows?.map(({ ministry, people, schedules }) => {
                const title = ministryPanelTitle(ministry);
                const leaders = people?.filter(person => person.role === "LIDER" && person.status === "ATIVO").map(person => person.displayName) ?? [];
                const titular = ministry.leaderName || people?.find(person => person.personId === ministry.leaderPersonId)?.displayName;
                const names = ministry.leaderPersonId
                  ? (titular ? [titular] : [])
                  : leaders.length > 0 ? leaders : ministry.leadership?.map(leader => leader.displayName) ?? [];
                const leaderSummary = ministryLeaderSummary(names);
                const count = schedules?.filter(row => row.status === "PUBLISHED" || row.status === "DRAFT").length;
                return <li key={ministry.id} className={s.directoryRow}>
                  <AppNavLink className={s.directoryName} href={ministryHref(ministry.id, "visao")}>
                    <span className={s.directoryIcon}><UIIcon name={ministry.slug === "atmosfera" ? "family" : "layers"} size={22} /></span>
                    <span className={s.directoryIdentity}>
                      <strong>{title}</strong>
                      {leaderSummary.visible && <span className={s.directoryLeadership}>
                        <small title={leaderSummary.full}>Liderança · {leaderSummary.visible}</small>
                        {leaderSummary.remaining > 0 && <small className={s.directoryMore} aria-label={`Mais ${leaderSummary.remaining} líderes`}>+​{leaderSummary.remaining}</small>}
                      </span>}
                    </span><UIIcon name="chevron" size={16} />
                  </AppNavLink>
                  <div className={s.directoryActions}>
                    <AppNavLink className={ui.workspaceQuiet} href={ministryHref(ministry.id, "integrantes")} aria-label={`Equipe ${people?.length ?? "—"} · ${title}`}>
                      <UIIcon name="people" size={16} /> Equipe <span>{people?.length ?? "—"}</span>
                    </AppNavLink>
                    <AppNavLink className={ui.workspaceQuiet} href={ministryHref(ministry.id, "escalas")} aria-label={`Escalas ${count ?? "—"} · ${title}`}>
                      <UIIcon name="calendar" size={16} /> Escalas <span>{count ?? "—"}</span>
                    </AppNavLink>
                  </div>
                </li>;
              })}
            </ul>
            <details className={s.directoryCompare}>
              <summary><UIIcon name="activity" size={17} /> Comparar os ministérios <UIIcon name="chevron" size={17} /></summary>
              <ReportDashboard>
                <ReportBars title="Integrantes por ministério" description="Selecione um ministério para abrir a equipe."
                  rows={rows.flatMap(({ ministry, people }) => people === null ? [] : [{
                    label: ministryPanelTitle(ministry), value: people.length, href: ministryHref(ministry.id, "integrantes"),
                  }]).sort((a, b) => b.value - a.value)} />
                <ReportBars title="Escalas por ministério" description="Escalas publicadas e em preparação."
                  rows={rows.flatMap(({ ministry, schedules }) => schedules === null ? [] : [{
                    label: ministryPanelTitle(ministry),
                    value: schedules.filter(row => row.status === "PUBLISHED" || row.status === "DRAFT").length,
                    detail: `${schedules.filter(row => row.status === "DRAFT").length} em preparação`,
                    href: ministryHref(ministry.id, "escalas"),
                  }]).sort((a, b) => b.value - a.value)} />
              </ReportDashboard>
            </details>
          </>}
        </>
      )}
    </div>
  );
}
