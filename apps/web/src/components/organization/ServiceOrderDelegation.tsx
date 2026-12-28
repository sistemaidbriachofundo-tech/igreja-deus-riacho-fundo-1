"use client";

import { useEffect, useState } from "react";
import { organizationError, organizationRequest, type Person } from "../../lib/church-organization";
import { Alert } from "../ui/Alert";
import ui from "../ui/ui.module.css";
import { PeoplePicker } from "./PeoplePicker";
import s from "./organization.module.css";

type Delegation = { revision: string | null; people: Person[] };

export function ServiceOrderDelegation() {
  const [data, setData] = useState<Delegation>();
  const [selected, setSelected] = useState<Person[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    setError("");
    void organizationRequest<Delegation>("/service-order/delegation").then(
      result => { if (live) { setData(result); setSelected(result.people); } },
      issue => { if (live) setError(organizationError(issue)); },
    );
    return () => { live = false; };
  }, [attempt]);

  async function save() {
    if (!data || busy) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const result = await organizationRequest<Delegation>("/service-order/delegation", "PUT", {
        personIds: selected.map(person => person.id), revision: data.revision,
      });
      setData(result); setSelected(result.people);
      setNotice("Pessoas de apoio da Ordem do Culto atualizadas.");
    } catch (issue) { setError(organizationError(issue)); }
    finally { setBusy(false); }
  }

  return <section className={s.card} aria-label="Apoio à Ordem do Culto">
    <h2>Apoio à Ordem do Culto</h2>
    <p className={s.muted}>Indique pessoas para ajudar o pastor a preparar a Ordem do Culto. O acesso fica restrito a esta função.</p>
    {error && <Alert appearance="workspace" tone="danger" title={error} />}
    {notice && <Alert appearance="workspace" tone="success" title={notice} />}
    {data ? <PeoplePicker label="Pessoas de apoio" value={selected.map(person => person.id)} people={selected} disabled={busy}
      onChange={(ids, added) => setSelected(current => [...current.filter(person => ids.includes(person.id)), ...(added ? [added] : [])])} />
      : !error && <p role="status">Carregando pessoas de apoio…</p>}
    <div className={s.actions}>
      <button type="button" className={ui.workspacePrimary} disabled={!data || busy} onClick={() => void save()}>Salvar pessoas de apoio</button>
      {error && <button type="button" className={ui.workspaceSecondary} disabled={busy} onClick={() => setAttempt(n => n + 1)}>Recarregar</button>}
    </div>
  </section>;
}
