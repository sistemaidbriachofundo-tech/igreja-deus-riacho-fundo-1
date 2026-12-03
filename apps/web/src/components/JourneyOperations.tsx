"use client";

import { sortByName } from "@idbrf/shared";
import { useEffect, useState, type FormEvent } from "react";
import { ApiRequestError, apiGet, apiPatch, apiPost } from "../lib/api";
import { dasError } from "../lib/das-operations";
import { filterRoster, pageOf } from "../lib/journey-roster";
import { clearPanelReads } from "../lib/panel-read";
import s from "./connection-desk.module.css";
import { UIIcon } from "./ui/UIIcon";

export type ConnectionPerson = { id: string; displayName: string };
type Enrollment = {
  id: string; personId: string; personName: string | null; mentorPersonId: string | null; mentorName: string | null;
  status: string; currentStageId?: string | null; groups: Array<{ id: string; name: string }>;
};
type FriendshipGroup = { id: string; name: string };
type Stage = { id: string; title: string; sortOrder: number; description?: string | null };
type Progress = { stages: Array<Stage & { completed: boolean; waived?: boolean }>; currentStageId?: string | null; canComplete?: boolean; enforceOrder?: boolean };
const statusLabels: Record<string, string> = { ACTIVE: "Em andamento", PAUSED: "Pausada", COMPLETED: "Concluída", CANCELLED: "Cancelada" };

export function PeopleSearch({ token, label, onSelect }: { token: string; label: string; onSelect: (person: ConnectionPerson) => void }) {
  const [query, setQuery] = useState("");
  const [people, setPeople] = useState<ConnectionPerson[]>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const text = query.trim();
    if (text.length < 2) {
      setPeople(undefined);
      setError("");
      return;
    }
    let active = true;
    const timer = window.setTimeout(() => {
      setBusy(true);
      void apiGet<{ people: ConnectionPerson[] }>("/discipleship/people?q=" + encodeURIComponent(text), token)
        .then(result => { if (active) setPeople(sortByName(result.people, person => person.displayName).slice(0, 8)); })
        .catch(problem => { if (active) { setPeople(undefined); setError(dasError(problem)); } })
        .finally(() => { if (active) setBusy(false); });
    }, 250);
    return () => { active = false; window.clearTimeout(timer); };
  }, [query, token]);
  const open = Boolean(people && people.length > 0);
  return <div className={s.suggest}>
    <label>{label}
      <input role="combobox" aria-autocomplete="list" aria-expanded={open} value={query} maxLength={100}
        onChange={event => { setQuery(event.target.value); setError(""); }} />
    </label>
    {busy && <p role="status">Buscando…</p>}
    {error && <p role="alert">{error}</p>}
    {people?.length === 0 && <p>Nenhuma pessoa encontrada. Continue digitando.</p>}
    {open && <ul className={s.suggestList} role="listbox">{people?.map(person => <li key={person.id} role="option">
      <button type="button" onClick={() => { onSelect(person); setPeople(undefined); setQuery(""); }}>{person.displayName}</button>
    </li>)}</ul>}
  </div>;
}

export function JourneyOperations({ token, trackId, initialPeople: people, initialStages: stages, groups = [], canStructure = true, onPeopleChange, onStagesChange }: {
  token: string; trackId: string; initialPeople: Enrollment[]; initialStages: Stage[];
  groups?: FriendshipGroup[];
  /** Etapa, mentor novo, progresso e grupo ficam com a liderança. A secretaria matricula e acompanha. */
  canStructure?: boolean;
  onPeopleChange: (people: Enrollment[]) => void;
  onStagesChange: (stages: Stage[]) => void;
}) {
  const [editingStage, setEditingStage] = useState<Stage | null>(null);
  const [stageTitle, setStageTitle] = useState("");
  const [stageDescription, setStageDescription] = useState("");
  const [person, setPerson] = useState<ConnectionPerson | null>(null);
  const [mentorId, setMentorId] = useState("");
  const [mentorCandidate, setMentorCandidate] = useState<ConnectionPerson | null>(null);
  const [mentors, setMentors] = useState<ConnectionPerson[]>();
  const [mentorError, setMentorError] = useState("");
  const [selected, setSelected] = useState("");
  const [progress, setProgress] = useState<Progress>();
  const [busy, setBusy] = useState(false);
  const [fault, setFault] = useState("");
  const [message, setMessage] = useState("");
  const [rosterQuery, setRosterQuery] = useState("");
  const [rosterStatus, setRosterStatus] = useState("");
  const [rosterMentor, setRosterMentor] = useState<"all" | "with" | "without">("all");
  const [rosterStage, setRosterStage] = useState("");
  const [rosterPage, setRosterPage] = useState(1);
  const [mentorQuery, setMentorQuery] = useState("");
  const [mentorPage, setMentorPage] = useState(1);
  const [assignMentorQuery, setAssignMentorQuery] = useState("");
  const track = encodeURIComponent(trackId);
  const stagePath = "/discipleship/tracks/" + track + "/stages";
  const mentorPath = "/discipleship/tracks/" + track + "/mentors";
  const enrollmentPath = "/discipleship/enrollments/" + encodeURIComponent(selected);
  const current = people.find(item => item.id === selected);
  const orderedPeople = sortByName(people, row => row.personName);
  const filteredPeople = filterRoster(orderedPeople, { query: rosterQuery, status: rosterStatus, mentor: rosterMentor, stageId: rosterStage });
  const roster = pageOf(filteredPeople, rosterPage);
  const activeEnrollments = orderedPeople.filter(row => row.status === "ACTIVE");
  const mentorMatches = (mentors ?? []).filter(mentor => mentor.displayName.toLocaleLowerCase("pt-BR").includes(mentorQuery.trim().toLocaleLowerCase("pt-BR")));
  const mentorRoster = pageOf(mentorMatches, mentorPage);
  const waitingForMentor = activeEnrollments.filter(row => !row.mentorPersonId).length;
  const progressPath = enrollmentPath + "/progress";

  useEffect(() => {
    let active = true;
    apiGet<{ mentors: ConnectionPerson[] }>(mentorPath, token).then(result => {
      if (active) setMentors(sortByName(result.mentors, mentor => mentor.displayName));
    }).catch(error => {
      if (active) setMentorError(dasError(error));
    });
    return () => { active = false; };
  }, [mentorPath, token]);

  async function operate(action: () => Promise<void>, success = "") {
    setBusy(true);
    setFault("");
    setMessage("");
    try {
      await action();
      if (success) { clearPanelReads(); setMessage(success); }
    } catch (error) {
      let message = dasError(error);
      if (error instanceof ApiRequestError && error.status === 409) {
        try {
          const details = JSON.parse(error.message);
          if (typeof details.code === "string" && details.code.startsWith("CONNECTION_") && typeof details.message === "string") message = details.message;
        } catch { /* Keep the general conflict message. */ }
      }
      setFault(message);
    }
    finally { setBusy(false); }
  }

  async function reloadPeople() {
    const result = await apiGet<{ enrollments: Array<Omit<Enrollment, "groups"> & { groups?: Enrollment["groups"] }> }>("/discipleship/enrollments?trackId=" + track, token);
    onPeopleChange(result.enrollments.map(row => ({ ...row, groups: row.groups ?? [] })));
  }

  return <section className={s.journeyTools} aria-labelledby="journey-operations">
    <h3 id="journey-operations">Acompanhamento da trilha</h3>
    {fault && <p className={s.notice} role="alert">{fault}</p>}
    {message && <p role="status">{message}</p>}
    <dl className={s.mentorStats}>
      <div><dt>Mentores cadastrados</dt><dd>{mentors?.length ?? "—"}</dd></div>
      <div><dt>Pessoas em acompanhamento</dt><dd>{activeEnrollments.length - waitingForMentor}</dd></div>
      <div><dt>Em andamento, sem mentor</dt><dd>{waitingForMentor}</dd></div>
    </dl>
    <section className={s.mentorDirectory} aria-labelledby="mentor-directory">
      <h4 id="mentor-directory">Mentores da trilha</h4>
      {mentorError ? <p role="alert">{mentorError}</p> : !mentors ? <p>Carregando mentores…</p>
        : mentors.length === 0 ? <p>Nenhum mentor cadastrado para esta trilha.</p>
        : <>
          {mentors.length > 8 && <label className={s.rosterField}>Buscar mentor
            <input value={mentorQuery} maxLength={80} onChange={event => { setMentorQuery(event.target.value); setMentorPage(1); }} />
          </label>}
          <ul className={s.mentorNames}>{mentorRoster.items.map(mentor => {
          const count = activeEnrollments.filter(row => row.mentorPersonId === mentor.id).length;
          return <li key={mentor.id}><strong>{mentor.displayName}</strong><span>{count} {count === 1 ? "pessoa acompanhada" : "pessoas acompanhadas"}</span></li>;
        })}</ul>
          <RosterPager page={mentorRoster.page} pages={mentorRoster.pages} total={mentorRoster.total} onPage={setMentorPage} />
        </>}
    </section>
    <div className={s.operationGrid}>
      {canStructure && <details className={s.operationPanel}>
        <summary><UIIcon name="plus" size={18} /> Cadastrar etapa</summary>
        <form className={s.operationForm} onSubmit={event => {
          event.preventDefault();
          void operate(async () => {
            await apiPost(stagePath, token, { title: stageTitle.trim(), description: stageDescription.trim() });
            setStageTitle(""); setStageDescription("");
            const updated = await apiGet<{ stages: Stage[] }>(stagePath, token);
            onStagesChange(updated.stages);
            if (selected) setProgress(await apiGet<Progress>(progressPath, token));
          }, "Etapa cadastrada.");
        }}>
          <label>Nome da etapa<input required maxLength={100} value={stageTitle} onChange={event => setStageTitle(event.target.value)} /></label>
          <label>Orientação para o participante<input maxLength={240} value={stageDescription} onChange={event => setStageDescription(event.target.value)} /></label>
          <button className={s.retry} type="submit" disabled={busy || !stageTitle.trim()}>Salvar etapa</button>
        </form>
      </details>}
      {canStructure && <details className={s.operationPanel}>
        <summary><UIIcon name="layers" size={18} /> Editar etapas da trilha</summary>
        {editingStage ? <form className={s.operationForm} key={editingStage.id} onSubmit={event => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          const title = String(form.get("title")).trim();
          const description = String(form.get("description")).trim();
          if (!title) return;
          void operate(async () => {
            const updated = await apiPatch<Stage>(stagePath + "/" + encodeURIComponent(editingStage.id), token, { title, description });
            onStagesChange(stages.map(stage => stage.id === updated.id ? updated : stage));
            setEditingStage(null);
            if (selected) setProgress(await apiGet<Progress>(progressPath, token));
          }, "Etapa atualizada.");
        }}>
          <label>Nome da etapa<input name="title" required maxLength={100} defaultValue={editingStage.title} autoFocus /></label>
          <label>Orientação para o participante<textarea name="description" maxLength={280} defaultValue={editingStage.description ?? ""} rows={3} /></label>
          <div className={s.requestActions}>
            <button type="submit" className={s.primaryAction} disabled={busy}>Salvar alterações</button>
            <button className={s.retry} type="button" disabled={busy} onClick={() => setEditingStage(null)}>Cancelar</button>
          </div>
        </form> : <ul className={s.operationList}>{stages.map(stage => <li key={stage.id}>
          <strong>{stage.title}</strong>
          <button className={s.retry} type="button" onClick={() => setEditingStage(stage)}>Editar<span className={s.srOnly}> {stage.title}</span></button>
        </li>)}</ul>}
      </details>}
      <details className={s.operationPanel}>
        <summary><UIIcon name="people" size={18} /> Matricular pessoa</summary>
        <PeopleSearch token={token} label="Nome da pessoa" onSelect={setPerson} />
        {person && <div className={s.requestActions}><strong>{person.displayName}</strong><button className={s.retry} type="button" disabled={busy}
          onClick={() => void operate(async () => {
            await apiPost("/discipleship/enrollments", token, { trackId, personId: person.id });
            setPerson(null);
            await reloadPeople();
          }, "Matrícula registrada.")}>Confirmar matrícula</button></div>}
      </details>
      {canStructure && <details className={s.operationPanel}>
        <summary><UIIcon name="family" size={18} /> Cadastro de mentores</summary>
        <PeopleSearch token={token} label="Buscar pessoa para cadastrar como mentor" onSelect={setMentorCandidate} />
        {mentorCandidate && <div className={s.requestActions}>
          <strong>{mentorCandidate.displayName}</strong>
          <button type="button" className={s.primaryAction} disabled={busy} onClick={() => void operate(async () => {
            await apiPost(mentorPath, token, { personId: mentorCandidate.id });
            const result = await apiGet<{ mentors: ConnectionPerson[] }>(mentorPath, token);
            setMentors(sortByName(result.mentors, mentor => mentor.displayName));
            setMentorError("");
            setMentorCandidate(null);
          }, "Mentor cadastrado.")}>Cadastrar mentor</button>
        </div>}
      </details>}
    </div>
    <h4 className={s.enrollmentHeading}>Pessoas na trilha</h4>
    <div className={s.rosterFilters}>
      <label className={s.rosterField}>Buscar pessoa ou mentor
        <input value={rosterQuery} maxLength={80} onChange={event => { setRosterQuery(event.target.value); setRosterPage(1); }} />
      </label>
      <label className={s.rosterField}>Situação
        <select value={rosterStatus} onChange={event => { setRosterStatus(event.target.value); setRosterPage(1); }}>
          <option value="">Todas</option>
          {Object.entries(statusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      <label className={s.rosterField}>Mentor
        <select value={rosterMentor} onChange={event => { setRosterMentor(event.target.value as typeof rosterMentor); setRosterPage(1); }}>
          <option value="all">Todos</option>
          <option value="with">Com mentor</option>
          <option value="without">Sem mentor</option>
        </select>
      </label>
      <label className={s.rosterField}>Etapa
        <select value={rosterStage} onChange={event => { setRosterStage(event.target.value); setRosterPage(1); }}>
          <option value="">Todas</option>
          {stages.map(stage => <option key={stage.id} value={stage.id}>{stage.title}</option>)}
        </select>
      </label>
    </div>
    {people.length === 0 ? <p className={s.notice}>Nenhuma pessoa matriculada.</p> :
      filteredPeople.length === 0 ? <p className={s.notice}>Nenhuma pessoa com esses filtros.</p> :
      <ul className={s.operationList}>{roster.items.map(row => <li key={row.id}>
        <div><strong>{row.personName || "Participante da trilha"}</strong><span>{statusLabels[row.status] || "Situação não informada"} · {row.mentorName || "Mentor a definir"}</span></div>
        <button type="button" className={s.retry} aria-pressed={selected === row.id} disabled={busy} onClick={() => {
          setSelected(row.id); setMentorId(row.mentorPersonId ?? ""); setProgress(undefined);
          void operate(async () => {
            setProgress(await apiGet<Progress>("/discipleship/enrollments/" + encodeURIComponent(row.id) + "/progress", token));
          });
        }}>Acompanhar <span className={s.srOnly}>{row.personName}</span></button>
      </li>)}</ul>}
    <RosterPager page={roster.page} pages={roster.pages} total={roster.total} onPage={setRosterPage} />
    {current && <div className={s.operationPanel}>
      <h4>{current.personName || "Acompanhamento individual"}</h4>
      <div className={s.operationForm}>
        <label className={s.rosterField}>Mentor da matrícula
          <input value={assignMentorQuery} maxLength={80} placeholder="Buscar mentor cadastrado" disabled={!mentors || busy}
            onChange={event => setAssignMentorQuery(event.target.value)} />
        </label>
        <p>Selecionado: {mentors?.find(person => person.id === mentorId)?.displayName ?? "Mentor a definir"}</p>
        <ul className={s.suggestList}>
          <li><button type="button" onClick={() => setMentorId("")}>Mentor a definir</button></li>
          {(mentors ?? []).filter(person => person.id !== current.personId && person.displayName.toLocaleLowerCase("pt-BR").includes(assignMentorQuery.trim().toLocaleLowerCase("pt-BR"))).slice(0, 8).map(person =>
            <li key={person.id}><button type="button" aria-pressed={mentorId === person.id} onClick={() => setMentorId(person.id)}>{person.displayName}</button></li>)}
        </ul>
        <button type="button" className={s.retry} disabled={!mentors || busy || mentorId === (current.mentorPersonId ?? "")} onClick={() => void operate(async () => {
          await apiPatch(enrollmentPath + "/mentor", token, { mentorPersonId: mentorId || null });
          await reloadPeople();
        }, "Mentor atualizado.")}>Salvar mentor</button>
      </div>
      {canStructure && <form className={s.operationForm} onSubmit={event => {
        event.preventDefault();
        const groupId = String(new FormData(event.currentTarget).get("groupId") ?? "");
        if (!groupId) return;
        void operate(async () => {
          await apiPost("/small-groups/" + encodeURIComponent(groupId) + "/members", token, { personId: current.personId, role: "MEMBER" });
          await reloadPeople();
        }, "Pessoa associada ao grupo.");
      }}>
        <label>Grupo de amizade
          <select name="groupId" key={current.id + (current.groups ?? []).map(group => group.id).join()} defaultValue="">
            <option value="">Escolher grupo</option>
            {sortByName(groups, group => group.name).map(group => <option key={group.id} value={group.id}>{group.name}</option>)}
          </select>
        </label>
        <button type="submit" className={s.retry} disabled={busy || groups.length === 0}>Associar ao grupo</button>
      </form>}
      <p>{current.groups?.length ? "Grupos: " + current.groups.map(group => group.name).join(", ") : "Nenhum grupo de amizade associado. O cadastro não tem subgrupo separado."}</p>
      {stages.length > 0 && progress && <ul className={s.operationList}>{progress.stages.map(stage => <li key={stage.id}>
        <div><strong>{stage.title}</strong><span>{stage.completed ? "Concluída" : stage.waived ? "Não se aplica à modalidade de ingresso" : stage.id === progress.currentStageId ? "Próxima etapa" : "Em aberto"}</span></div>
        {canStructure && !stage.waived && <button type="button" className={s.retry} disabled={busy || current.status !== "ACTIVE" ||
          (progress.enforceOrder && !stage.completed && stage.id !== progress.currentStageId)}
          onClick={() => void operate(async () => {
            await apiPost(progressPath, token, { stageId: stage.id, kind: stage.completed ? "REOPENED" : "COMPLETED" });
            setProgress(await apiGet<Progress>(progressPath, token));
          }, "Progresso atualizado.")}>{stage.completed ? "Reabrir etapa" : "Concluir etapa"}<span className={s.srOnly}> {stage.title}</span></button>}
      </li>)}</ul>}
      <form className={s.operationForm} onSubmit={event => {
        event.preventDefault();
        const status = new FormData(event.currentTarget).get("status");
        void operate(async () => {
          await apiPatch(enrollmentPath, token, { status });
          await reloadPeople();
        }, "Situação atualizada.");
      }}>
        <label>Situação da matrícula<select name="status" key={current.id + current.status} defaultValue={current.status}>
          {Object.entries(statusLabels).map(([value, label]) => <option key={value} value={value}
            disabled={value === "COMPLETED" && current.status !== "COMPLETED" && progress?.canComplete === false}>{label}</option>)}
        </select></label>
        <button type="submit" className={s.retry} disabled={busy}>Salvar situação</button>
      </form>
    </div>}
  </section>;
}

function RosterPager({ page, pages, total, onPage }: { page: number; pages: number; total: number; onPage: (page: number) => void }) {
  if (total <= 8) return null;
  return <div className={s.pager}>
    <button type="button" className={s.retry} disabled={page <= 1} onClick={() => onPage(page - 1)}>Anterior</button>
    <span>Página {page} de {pages}</span>
    <button type="button" className={s.retry} disabled={page >= pages} onClick={() => onPage(page + 1)}>Próxima</button>
  </div>;
}
