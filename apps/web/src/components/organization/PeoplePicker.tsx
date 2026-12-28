"use client";

import { useEffect, useState } from "react";
import { organizationError, organizationRequest, type Person } from "../../lib/church-organization";
import { Input } from "../ui/Input";
import s from "./organization.module.css";

export function PersonSearch({ label, onSelect, exclude = [], requireAccount = false, disabled = false }: {
  label: string; onSelect: (person: Person) => void; exclude?: readonly string[];
  requireAccount?: boolean; disabled?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [people, setPeople] = useState<Person[]>([]);
  const [error, setError] = useState("");
  const [searched, setSearched] = useState(false);

  useEffect(() => {
    const q = query.trim();
    setPeople([]); setError(""); setSearched(false);
    if (q.length < 2 || disabled) return;
    let live = true;
    const timer = window.setTimeout(() => {
      void organizationRequest<{ people: Person[] }>(`/people?q=${encodeURIComponent(q)}`).then(
        result => { if (live) { setPeople(result.people); setSearched(true); } },
        issue => { if (live) setError(organizationError(issue)); },
      );
    }, 250);
    return () => { live = false; window.clearTimeout(timer); };
  }, [query, disabled]);

  const visible = people.filter(person => !exclude.includes(person.id));
  return <div className={s.search}>
    <Input label={label} type="search" value={query} disabled={disabled} maxLength={100}
      placeholder="Digite ao menos duas letras" onChange={event => setQuery(event.target.value)} />
    {error && <p role="alert">{error}</p>}
    {visible.length > 0 && <ul className={s.results} aria-label={`Resultados: ${label}`}>
      {visible.map(person => <li key={person.id}>
        <button type="button" disabled={disabled || (requireAccount && !person.hasAccount)}
          onClick={() => { onSelect(person); setQuery(""); }}>
          <span>{person.displayName}</span>
          <span className={s.muted}>{requireAccount && !person.hasAccount ? "Sem conta ativa" : "Selecionar"}</span>
        </button>
      </li>)}
    </ul>}
    {searched && visible.length === 0 && <p className={s.muted} role="status">Nenhuma pessoa disponível encontrada.</p>}
  </div>;
}

export function PeoplePicker({ label, value, people, onChange, disabled = false, requireAccount = true }: {
  label: string; value: string[]; people: readonly Person[]; onChange: (ids: string[], added?: Person) => void;
  disabled?: boolean; requireAccount?: boolean;
}) {
  return <fieldset className={s.fieldset} disabled={disabled}>
    <legend>{label}</legend>
    {value.length > 0 ? <div className={s.chips}>{value.map(id => {
      const name = people.find(person => person.id === id)?.displayName ?? "Pessoa cadastrada";
      return <span className={s.chip} key={id}>{name}
        {!disabled && <button type="button" aria-label={`Remover ${name}`} onClick={() => onChange(value.filter(item => item !== id))}>×</button>}
      </span>;
    })}</div> : <p className={s.muted}>Nenhuma pessoa selecionada.</p>}
    {!disabled && <PersonSearch label={`Adicionar pessoa — ${label}`} exclude={value} requireAccount={requireAccount}
      onSelect={person => onChange([...value, person.id], person)} />}
  </fieldset>;
}

export function Check({ label, checked, onChange, disabled = false }: {
  label: string; checked: boolean; onChange: (checked: boolean) => void; disabled?: boolean;
}) {
  return <label className={s.check}>
    <input type="checkbox" checked={checked} disabled={disabled} onChange={event => onChange(event.target.checked)} />
    <span>{label}</span>
  </label>;
}
