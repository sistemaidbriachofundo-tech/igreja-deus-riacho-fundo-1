"use client";

import { RepertoireDesk } from "./RepertoireDesk";
import { useEffect, useState, type ReactNode } from "react";
import { formatChurchDate } from "../../lib/das-operations";
import { assignmentStatusLabel, type PersonalAssignment } from "../../lib/serving-rosters";
import { UIIcon } from "../ui/UIIcon";
import { useActionConfirmation } from "../ui/ActionConfirmation";
import styles from "./member-schedule.module.css";

const dateLabel = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo", weekday: "long", day: "numeric", month: "long",
});
const clock = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo", hour: "numeric", minute: "2-digit", hourCycle: "h23",
});

function isUpcoming(item: PersonalAssignment, now: number) {
  return item.rosterStatus === "PUBLISHED" && Date.parse(item.serviceAt) >= now &&
    item.status !== "DECLINED" && item.status !== "SUBSTITUTED";
}

export function MemberSpace({
  assignments, busy, notice, onConfirm, onDecline, invitations, availability,
}: {
  assignments: readonly PersonalAssignment[];
  busy: boolean;
  notice: string;
  onConfirm: (assignmentId: string) => void;
  onDecline: (assignmentId: string) => void;
  invitations?: ReactNode;
  availability?: ReactNode;
}) {
  const { confirm, confirmation } = useActionConfirmation();
  const [target, setTarget] = useState("");
  useEffect(() => {
    function readTarget() { setTarget(window.location.hash.slice(1)); }
    readTarget();
    window.addEventListener("hashchange", readTarget);
    return () => window.removeEventListener("hashchange", readTarget);
  }, []);
  useEffect(() => {
    if (!target.startsWith("escala-")) return;
    const article = document.getElementById(target);
    if (article) {
      article.closest("details")?.setAttribute("open", "");
      article.scrollIntoView({ block: "center" });
    }
  }, [assignments, target]);

  const now = Date.now();
  const ordered = [...assignments].filter(item => item.rosterStatus !== "DRAFT")
    .sort((a, b) => Date.parse(a.serviceAt) - Date.parse(b.serviceAt));
  const upcoming = ordered.filter(item => isUpcoming(item, now));
  const previous = ordered.filter(item => !isUpcoming(item, now)).reverse();
  const pending = upcoming.filter(item => (item.ownResponseStatus ?? item.status) === "PENDING");

  async function decline(item: PersonalAssignment) {
    if (await confirm({
      title: "Você não poderá servir neste culto?",
      subject: `${item.moduleName ?? item.roleLabel} · ${formatChurchDate(item.serviceAt)}`,
      description: "A liderança receberá sua resposta e poderá chamar outra pessoa.",
      action: "Registrar recusa",
      cancel: "Voltar",
      tone: "danger",
    })) onDecline(item.id);
  }

  function renderAssignment(item: PersonalAssignment, featured = false) {
    const date = new Date(item.serviceAt);
    const status = item.ownResponseStatus ?? item.status;
    const open = isUpcoming(item, now) && status === "PENDING";
    const team = item.moduleName ?? item.roleLabel;
    const closed = status === "PENDING" && !open;
    return (
      <article key={item.id} className={styles.assignment} data-featured={featured}
        id={`escala-${item.id}`} data-assignment={item.id}>
        <div className={styles.heading}>
          <span className={styles.status} data-status={closed ? "CLOSED" : status}>
            {status === "CONFIRMED" && <UIIcon name="check" size={17} />}
            {closed ? "Encerrada sem resposta" : open ? "Aguardando sua resposta" : assignmentStatusLabel[status]}
          </span>
          <time dateTime={item.serviceAt} className={styles.when}>
            <span>{dateLabel.format(date)}</span>
            <strong>{clock.format(date).replace(":00", "h").replace(":", "h")}</strong>
          </time>
          <h3>{team}</h3>
          {item.title !== team && <p>{item.title}</p>}
        </div>
        <dl className={styles.memberDetails}>
          {item.ministryName && item.ministryName !== team && <div><dt>Ministério</dt><dd>{item.ministryName}</dd></div>}
          <div><dt>Sua função</dt><dd>{item.roleLabel}</dd></div>
          {(item.locationName || item.sector || item.zone || item.side) && <div>
            <dt>Local</dt>
            <dd>{[item.locationName, item.sector && `Setor ${item.sector}`, item.zone && `Zona ${item.zone}`, item.side && `Lado ${item.side}`].filter(Boolean).join(" · ")}</dd>
          </div>}
        </dl>
        {isUpcoming(item, now) && <div className={styles.arrival}>
          {item.arrivalContactName && <p><strong>Ao chegar, procure {item.arrivalContactName}.</strong></p>}
          {item.arrivalInstructions && <p>{item.arrivalInstructions}</p>}
          {!item.arrivalContactName && !item.arrivalInstructions && <p>Ao chegar, procure a liderança da sua equipe.</p>}
        </div>}
        {item.companionName && <p className={styles.context}>
          <strong>Você serve com {item.companionName}.</strong>
          {item.companionResponseStatus && <span>{assignmentStatusLabel[item.companionResponseStatus]}</span>}
        </p>}
        {!item.companionName && item.participation === "partner" && <p className={styles.context}>Participação em dupla</p>}
        {item.substituteForId && <p className={styles.context}>Substituição</p>}
        {item.sameDayConflict && <p className={styles.context}>Você tem outra posição na escala deste dia.</p>}
        {item.ministrySlug === "louvor" && item.rosterStatus === "PUBLISHED" && <RepertoireDesk assignmentId={item.id} />}
        {open && (
          <div className={styles.actions} aria-busy={busy}>
            <button type="button" className={styles.primary} disabled={busy} onClick={() => onConfirm(item.id)}>
              <UIIcon name="check" size={21} /> {busy ? "Aguarde…" : "Confirmar presença"}
            </button>
            <button type="button" className={styles.secondary} disabled={busy} onClick={() => void decline(item)}>{busy ? "Aguarde…" : "Não posso servir"}</button>
          </div>
        )}
      </article>
    );
  }

  return (
    <div data-surface="membro" className={styles.workspace}>
      {confirmation}
      {notice && <p className={styles.notice} role="status" data-persist="roster">{notice}</p>}
      {upcoming.length > 0 && <div className={styles.memberSummary} aria-label="Resumo das suas escalas">
        <span><strong>{upcoming.length}</strong> {upcoming.length === 1 ? "próxima escala" : "próximas escalas"}</span>
        {pending.length > 0
          ? <a href={`#escala-${pending[0].id}`}>{pending.length} {pending.length === 1 ? "aguardando sua resposta" : "aguardando suas respostas"}</a>
          : <span>Todas as próximas escalas foram respondidas</span>}
      </div>}
      <section aria-labelledby="member-next-roster">
        <h2 id="member-next-roster">Próxima escala</h2>
        {upcoming[0] ? renderAssignment(upcoming[0], true) : <div className={styles.empty} role="status" data-agenda="empty">
          <span className={styles.emptyIcon}><UIIcon name="calendar" size={25} /></span>
          <div><strong>Você ainda não tem uma próxima escala publicada.</strong>
          <p>Quando a liderança publicar seu próximo compromisso, ele aparecerá aqui.</p></div>
        </div>}
      </section>
      {invitations}
      {availability}
      {upcoming.length > 1 && <section aria-labelledby="member-other-rosters">
        <h2 id="member-other-rosters">Outras escalas</h2>
        <div className={styles.list}>{upcoming.slice(1).map(item => renderAssignment(item))}</div>
      </section>}
      {previous.length > 0 && <details className={styles.history}>
        <summary>Histórico de escalas <span className={styles.historyCount}>{previous.length}</span></summary>
        <div className={styles.list}>{previous.map(item => renderAssignment(item))}</div>
      </details>}
    </div>
  );
}
