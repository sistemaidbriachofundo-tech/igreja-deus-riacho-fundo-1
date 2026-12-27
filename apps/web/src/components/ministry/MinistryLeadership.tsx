"use client";

import { useEffect, useState, type FormEvent } from "react";
import { apiGet, apiPatch } from "../../lib/api";
import type { FormalMember } from "../../lib/ministry-desk";
import { PersonPortrait } from "../PersonPortrait";
import ui from "../ui/ui.module.css";
import home from "./ministry-home.module.css";
import s from "./ministry-leadership.module.css";

type Leadership = {
  leader: { id: string; displayName: string; access: "ACTIVE" | "NO_ACCOUNT" | "BLOCKED" } | null;
  moduleLeaders: Array<{ personId: string; displayName: string; moduleId: string; moduleName: string }>;
  legacyLeaders: Array<{ id: string; displayName: string }>;
  blockedLeaders: Array<{ id: string; displayName: string }>;
  canEdit: boolean;
  people: Array<{ id: string; displayName: string; hasAccount: boolean }>;
};

const REMOVE = "__remove__";

function message(error: unknown) {
  return error instanceof Error && error.message ? error.message : "Não foi possível concluir a operação.";
}

export function MinistryLeadership({ token, ministryId, members, fallback, onSaved }: {
  token: string;
  ministryId: string;
  members: FormalMember[];
  fallback: Array<{ name: string; role: string }>;
  onSaved: () => void;
}) {
  const path = `/ministries/${encodeURIComponent(ministryId)}/leadership`;
  const [data, setData] = useState<Leadership | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [editing, setEditing] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Leadership["people"]>([]);
  const [selected, setSelected] = useState("");
  const [selectedLabel, setSelectedLabel] = useState("");
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let active = true;
    void apiGet<Leadership>(path, token).then(result => {
      if (active) { setData(result); setError(""); }
    }).catch(err => {
      if (active) setError(message(err));
    });
    return () => { active = false; };
  }, [path, token, revision]);

  useEffect(() => {
    const q = query.trim();
    if (!editing || q.length < 2) {
      setResults([]);
      return;
    }
    let active = true;
    const timer = window.setTimeout(() => {
      void apiGet<Leadership>(`${path}?q=${encodeURIComponent(q)}`, token).then(result => {
        if (active) { setResults(result.people); setError(""); }
      }).catch(err => {
        if (active) { setResults([]); setError(message(err)); }
      });
    }, 250);
    return () => { active = false; window.clearTimeout(timer); };
  }, [editing, path, query, token]);

  const activeMembers = members.filter(member => member.status === "ATIVO");
  const options = new Map<string, string>();
  for (const member of activeMembers) options.set(member.personId, member.displayName);
  if (data?.leader) options.set(data.leader.id, data.leader.displayName);
  for (const legacy of data?.legacyLeaders ?? []) options.set(legacy.id, legacy.displayName);
  for (const person of results) {
    options.set(person.id, person.displayName + (person.hasAccount ? "" : " (sem conta ativa)"));
  }
  // Keep a selected search result available if the search text changes.
  if (selected && selected !== REMOVE && !options.has(selected)) options.set(selected, selectedLabel);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!data || !selected || busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await apiPatch<Leadership>(path, token, {
        leaderPersonId: selected === REMOVE ? null : selected,
        expectedLeaderPersonId: data.leader?.id ?? null,
      });
      setData(result);
      setEditing(false);
      setNotice(result.leader
        ? `Liderança do ministério atualizada: ${result.leader.displayName}.`
        : "Liderança removida e acesso do ministério revogado.");
      onSaved();
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  }

  const coordinators = activeMembers.filter(member => member.role === "COORDENADOR" && member.personId !== data?.leader?.id);
  const rows: Array<{ key: string; name: string; role: string }> = [];
  if (data) {
    if (data.leader) {
      const access = data.leader.access === "ACTIVE"
        ? "Acesso de liderança ativo"
        : data.leader.access === "NO_ACCOUNT"
          ? "O acesso será liberado quando a conta for ativada"
          : "Conta sem acesso de liderança";
      rows.push({ key: "leader", name: data.leader.displayName, role: `Líder do ministério · ${access}` });
    }
    for (const legacy of data.legacyLeaders) {
      rows.push({ key: `legacy:${legacy.id}`, name: legacy.displayName, role: "Acesso de liderança anterior · defina o responsável" });
    }
    for (const module of data.moduleLeaders) {
      rows.push({ key: `module:${module.moduleId}:${module.personId}`, name: module.displayName, role: `Líder de módulo · ${module.moduleName}` });
    }
    for (const coordinator of coordinators) {
      rows.push({ key: `coordinator:${coordinator.id}`, name: coordinator.displayName, role: "Coordenação da equipe" });
    }
  } else {
    fallback.forEach((item, index) => rows.push({ key: String(index), name: item.name, role: item.role }));
  }

  return <>
    {rows.length > 0 ? (
      <ul className={home.leaders}>
        {rows.map(row => (
          <li key={row.key}>
            <PersonPortrait name={row.name} />
            <span><strong>{row.name}</strong><small>{row.role}</small></span>
          </li>
        ))}
      </ul>
    ) : <p>{data ? "Este ministério ainda não tem um líder definido." : "Carregando liderança…"}</p>}

    {data && data.blockedLeaders.length > 0 && (
      <p>Acesso anterior desativado: {data.blockedLeaders.map(person => person.displayName).join(", ")}.</p>
    )}

    {data?.canEdit && !editing && (
      <div className={s.actions}>
        <button type="button" className={ui.workspaceSecondary} onClick={() => {
          setEditing(true);
          setSelected(data.leader?.id ?? "");
          setSelectedLabel(data.leader?.displayName ?? "");
          setQuery("");
          setError("");
          setNotice("");
        }}>
          {data.leader ? "Alterar líder" : "Definir líder"}
        </button>
      </div>
    )}

    {data?.canEdit && editing && (
      <form className={s.form} onSubmit={save} aria-label="Alterar liderança do ministério">
        <label>
          Buscar pessoa pelo nome
          <input type="search" value={query} maxLength={100} onChange={event => setQuery(event.target.value)} placeholder="Digite ao menos 2 letras" />
        </label>
        <label>
          Líder do ministério
          <select value={selected} required onChange={event => {
            setSelected(event.target.value);
            setSelectedLabel(options.get(event.target.value) ?? "");
          }}>
            <option value="">Selecione uma pessoa</option>
            {[...options].map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            {(data.leader || data.legacyLeaders.length > 0) && <option value={REMOVE}>Remover liderança</option>}
          </select>
        </label>
        <p>Ao salvar, o líder escolhido recebe o acesso ao ministério e a liderança anterior perde esse acesso. Os acessos a outros ministérios são mantidos.</p>
        <div className={s.actions}>
          <button type="submit" className={ui.workspacePrimary} disabled={busy || !selected}>
            {busy ? "Salvando…" : "Salvar liderança"}
          </button>
          <button type="button" className={ui.workspaceSecondary} disabled={busy} onClick={() => { setEditing(false); setError(""); }}>
            Cancelar
          </button>
        </div>
      </form>
    )}
    {notice && <p role="status">{notice}</p>}
    {error && <div role="alert" className={s.error}>
      <span>{error}</span>
      <button type="button" className={ui.workspaceQuiet} onClick={() => setRevision(value => value + 1)}>Atualizar liderança</button>
    </div>}
  </>;
}
