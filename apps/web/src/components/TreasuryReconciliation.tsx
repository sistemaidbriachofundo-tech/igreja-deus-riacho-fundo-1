"use client";

import { useEffect, useState } from "react";
import { apiGet, apiPost } from "../lib/api";
import { dasError, formatBRL } from "../lib/das-operations";
import { useFeedback } from "./ui/FeedbackProvider";
import { UIIcon } from "./ui/UIIcon";
import ui from "./ui/ui.module.css";
import styles from "./treasury-panel.module.css";

export type ReconciliationItem = {
  id: string;
  title: string;
  periodStart: string;
  periodEnd: string;
  status: string;
};

type Suggestion = {
  lineId: string;
  entryId: string;
  amountCents: number;
  postedAt: string;
  description: string;
  entryDescription: string;
};

export function reconciliationStatusLabel(status: string) {
  if (status === "OPEN") return "Aberta";
  if (status === "PENDING_APPROVAL") return "Aguardando dupla aprovação";
  if (status === "APPROVED") return "Aprovada";
  if (status === "CLOSED") return "Fechada";
  return "Estado não informado";
}

function shortDate(value: string) {
  const [year, month, day] = value.slice(0, 10).split("-");
  return year && month && day ? `${day}/${month}/${year}` : value;
}

export function TreasuryReconciliation({
  token,
  from,
  to,
  canWrite,
  items,
  note,
  loading,
  onChanged,
}: {
  token: string;
  from: string;
  to: string;
  canWrite: boolean;
  items: ReconciliationItem[];
  note: string;
  loading: boolean;
  onChanged: () => void;
}) {
  const { showFeedback } = useFeedback();
  const [suggestions, setSuggestions] = useState<Suggestion[] | null>(null);
  const [suggestionNote, setSuggestionNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const periodReady = /^\d{4}-\d{2}-\d{2}$/.test(from) && /^\d{4}-\d{2}-\d{2}$/.test(to) && from <= to;

  useEffect(() => {
    if (!periodReady) {
      setSuggestions(null);
      setSuggestionNote("");
      return;
    }
    let cancelled = false;
    setSuggestionNote("");
    const query = new URLSearchParams({ from, to });
    void apiGet<{ suggestions?: Suggestion[] }>("/ledger/bank-lines/suggestions?" + query.toString(), token)
      .then(payload => {
        if (cancelled) return;
        setSuggestions(Array.isArray(payload.suggestions) ? payload.suggestions : []);
      })
      .catch(error => {
        if (cancelled) return;
        setSuggestions(null);
        setSuggestionNote(dasError(error));
      });
    return () => { cancelled = true; };
  }, [token, from, to, periodReady, attempt]);

  async function run(action: () => Promise<void>, success: { title: string; message: string }) {
    if (busy) return;
    setBusy(true);
    try {
      await action();
      showFeedback({ tone: "success", ...success });
      onChanged();
    } catch (error) {
      showFeedback({ tone: "error", title: "Conciliação não concluída", message: dasError(error) });
    } finally {
      setBusy(false);
    }
  }

  return <section className={`${styles.card} ${styles.financialSurface}`} aria-label="Conciliações">
    <div className={styles.statementWorkspace}>
      <h2>Conciliações</h2>
      <p>Compare os lançamentos aprovados com o extrato importado. BRB e Sicoob não são consultados.</p>
      {canWrite && <button className={ui.workspacePrimary} type="button" disabled={busy || !periodReady} onClick={() => void run(async () => {
        await apiPost("/ledger/reconciliations", token, {
          title: `Conciliação ${from} a ${to}`,
          periodStart: from,
          periodEnd: to,
        });
      }, { title: "Conciliação aberta", message: "O período ficou em aberto para conferência. Nada foi enviado ao banco." })}>
        Abrir conciliação deste período
      </button>}
      {!periodReady && <p className={styles.unavailable} role="status">Escolha a data inicial e a final para abrir a conciliação e ver sugestões.</p>}
      {loading && <p role="status">Consultando conciliações…</p>}
      {note && <p className={styles.unavailable} role="alert">{note}</p>}
      {!loading && !note && items.length === 0 && <p>Nenhuma conciliação registrada neste ambiente.</p>}
      {items.map(item => <article key={item.id} className={styles.row}>
        <div className={styles.reconcileIdentity}>
          <span className={styles.movementIcon}><UIIcon name={item.status === "CLOSED" ? "check" : "clock"} size={17} /></span>
          <div><strong>{item.title || "Conciliação"}</strong><small>{shortDate(item.periodStart)} a {shortDate(item.periodEnd)}</small></div>
        </div>
        <span className={styles.reconcileState} data-closed={item.status === "CLOSED"}>{reconciliationStatusLabel(item.status)}</span>
        {canWrite && item.status === "OPEN" && <button className={ui.workspaceSecondary} type="button" disabled={busy} onClick={() => void run(async () => {
          await apiPost("/ledger/reconciliations/" + encodeURIComponent(item.id) + "/submit", token, {});
        }, { title: "Conciliação enviada", message: "O período aguarda a dupla aprovação." })}>Enviar para aprovação</button>}
      </article>)}
      {periodReady && suggestionNote && <p className={styles.unavailable} role="alert">{suggestionNote} <button className={ui.workspaceSecondary} type="button" onClick={() => { setSuggestionNote(""); setAttempt(value => value + 1); }}>Tentar de novo</button></p>}
      {periodReady && suggestions && <div>
        <h3>Sugestões do período</h3>
        {suggestions.length === 0
          ? <p>Nenhuma linha importada coincide em valor e dia com um lançamento aprovado ainda sem vínculo.</p>
          : <ul>{suggestions.map(item => <li key={item.lineId}>
            <span>{shortDate(item.postedAt)} · {item.description} · {formatBRL(item.amountCents)} · {item.entryDescription}</span>
            {canWrite && <button className={ui.workspaceSecondary} type="button" disabled={busy} onClick={() => void run(async () => {
              await apiPost("/ledger/bank-lines/" + encodeURIComponent(item.lineId) + "/match", token, { entryId: item.entryId });
              setSuggestions(current => current?.filter(row => row.lineId !== item.lineId) ?? []);
            }, { title: "Vínculo registrado", message: "A linha do extrato ficou ligada ao lançamento. Nenhum banco foi contactado." })}>Vincular</button>}
          </li>)}</ul>}
      </div>}
    </div>
  </section>;
}
