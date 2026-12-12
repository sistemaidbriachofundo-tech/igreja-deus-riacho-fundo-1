"use client";

import { useEffect, useState } from "react";
import { apiGet, apiPost } from "../../lib/api";
import { dasError } from "../../lib/das-operations";
import { findSameDayBlocks, parseRosterList } from "../../lib/serving-rosters";
import { MinistryRosterDesk } from "../serving/MinistryRosterDesk";
import ui from "../ui/ui.module.css";
import styles from "./ministry-home.module.css";

type Props = {
  token: string;
  ministryId: string;
  ministryName: string;
  eventId: string;
  roles: readonly string[];
  actorPersonId: string;
};

/** Escala do ministério ligada ao evento, sem inscrição, pagamento ou gestão. */
export function MinistryEventScale({ token, ministryId, ministryName, eventId, roles, actorPersonId }: Props) {
  const path = `/rosters/by-event/${encodeURIComponent(eventId)}?ministryId=${encodeURIComponent(ministryId)}`;
  const [data, setData] = useState<{ rosters: ReturnType<typeof parseRosterList>; canCreate: boolean } | null>(null);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [revision, refresh] = useState(0);

  useEffect(() => {
    let current = true;
    setData(null);
    void apiGet<{ canCreate?: unknown }>(path, token)
      .then((body) => {
        if (current) setData({ rosters: parseRosterList(body).filter((roster) => roster.ministryId === ministryId), canCreate: body.canCreate === true });
      })
      .catch((error: unknown) => {
        if (current) setNotice(dasError(error));
      });
    return () => { current = false; };
  }, [path, token, ministryId, revision]);

  async function run(url: string, label: string, body?: unknown) {
    if (busy) return;
    setBusy(true);
    setNotice("");
    try {
      await apiPost(url, token, body);
      refresh((value) => value + 1);
      setNotice(label);
    } catch (error) {
      setNotice(dasError(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={styles.escala} aria-labelledby="escala-evento-title" data-event-scale={eventId}>
      <h2 id="escala-evento-title">Escala deste ministério no evento</h2>
      <p>Somente a equipe de {ministryName}. Inscrições e pagamentos do evento não aparecem aqui.</p>
      {notice ? <p role="status">{notice}</p> : null}
      {!data && !notice ? <p role="status">Carregando a escala deste ministério.</p> : null}
      {data?.canCreate ? (
        <button type="button" className={ui.workspacePrimary} disabled={busy} onClick={() => void run(path, "Rascunho da escala criado.")}>
          Criar escala deste ministério
        </button>
      ) : null}
      {data ? (
        <MinistryRosterDesk
          surface="event"
          eventName={ministryName}
          eventPeoplePath={path.replace("?", "/people?")}
          ministry={{ id: ministryId, name: ministryName, slug: "", scheduleText: null, leaderPersonId: null }}
          rosters={data.rosters}
          blocks={findSameDayBlocks(data.rosters)}
          roles={roles}
          actorPersonId={actorPersonId}
          token={token}
          busy={busy}
          notice=""
          onAddSlot={(id, roleLabel, requiresCouple) => void run(`/rosters/${id}/slots`, "Função adicionada.", { roleLabel, requiresCouple })}
          onAssign={(id, personId, partnerPersonId) => void run(`/rosters/slots/${id}/assign`, "Pessoa escalada.", { personId, ...(partnerPersonId ? { partnerPersonId } : {}) })}
          onConfirm={(id) => void run(`/rosters/assignments/${id}/confirm`, "Participação confirmada.")}
          onDecline={(id) => void run(`/rosters/assignments/${id}/decline`, "Recusa registrada.")}
          onSubstitute={(id, personId) => void run(`/rosters/assignments/${id}/substitute`, "Substituição registrada.", { personId })}
          onPublish={(id) => void run(`/rosters/${id}/publish`, "Escala publicada.")}
          onClose={(id) => void run(`/rosters/${id}/close`, "Escala encerrada.")}
        />
      ) : null}
    </section>
  );
}
