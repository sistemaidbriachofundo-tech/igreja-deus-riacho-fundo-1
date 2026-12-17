"use client";

import { useEffect, useState, type FormEvent } from "react";
import { PersonPicker, canSearchPersons, type PersonOption } from "../PersonPicker";
import { OpenWhatsAppLink } from "../OpenWhatsAppLink";
import { RepertoireDesk } from "./RepertoireDesk";
import { RosterPreviewPanel } from "./RosterPreviewPanel";
import { apiGet } from "../../lib/api";
import { publicRosterName, rosterPersonLabel } from "../../lib/roster-person-name";
import { formatChurchDate } from "../../lib/das-operations";
import { acceptFormalMembers } from "../../lib/ministry-desk";
import {
  assignmentStatusLabel,
  blocksForRoster,
  canConfirmAssignment,
  canSubstituteAssignment,
  isRosterLead,
  otherRosterTitles,
  rosterStatusLabel,
  type MinistryView,
  type RosterView,
  type ServingSurfaceId,
  type SimultaneousBlock,
} from "../../lib/serving-rosters";
import styles from "./serving.module.css";

type Props = {
  surface: ServingSurfaceId | "event";
  eventPeoplePath?: string;
  eventName?: string;
  ministry: MinistryView | null;
  rosters: RosterView[];
  blocks: SimultaneousBlock[];
  roles: readonly string[];
  actorPersonId: string;
  token: string;
  busy: boolean;
  notice: string;
  onCreate?: (input: { title: string; serviceAtLocal: string }) => void;
  onAddSlot: (rosterId: string, roleLabel: string, requiresCouple: boolean) => void;
  onAssign: (slotId: string, personId: string, partnerPersonId: string) => void;
  onConfirm: (assignmentId: string) => void;
  onDecline: (assignmentId: string) => void;
  onSubstitute: (assignmentId: string, personId: string) => void;
  onPublish: (rosterId: string) => void;
  onClose: (rosterId: string) => void;
};

export function MinistryRosterDesk({
  surface,
  eventPeoplePath,
  eventName,
  ministry,
  rosters,
  blocks,
  roles,
  actorPersonId,
  token,
  busy,
  notice,
  onCreate,
  onAddSlot,
  onAssign,
  onConfirm,
  onDecline,
  onSubstitute,
  onPublish,
  onClose,
}: Props) {
  const lead = isRosterLead(roles);
  const [title, setTitle] = useState("");
  const [serviceAtLocal, setServiceAtLocal] = useState("");
  const [roleDraft, setRoleDraft] = useState<Record<string, { label: string; couple: boolean }>>({});
  const [assignDraft, setAssignDraft] = useState<Record<string, { personId: string; partnerPersonId: string }>>({});
  const [replacement, setReplacement] = useState<Record<string, string>>({});
  const [teamPeople, setTeamPeople] = useState<PersonOption[]>([]);

  useEffect(() => {
    if (!ministry?.id || !token || eventPeoplePath || canSearchPersons(roles)) {
      setTeamPeople([]);
      return;
    }
    let cancelled = false;
    void apiGet<unknown>(`/ministry-scope/${encodeURIComponent(ministry.id)}/formal-memberships`, token)
      .then((body) => {
        if (cancelled) return;
        const members = acceptFormalMembers(body) ?? [];
        setTeamPeople(
          members
            .filter((member) => member.status === "ATIVO" || member.status === "CONVIDADO")
            .map((member) => ({ id: member.personId, displayName: publicRosterName(member.displayName) ?? "Integrante" })),
        );
      })
      .catch(() => {
        if (!cancelled) setTeamPeople([]);
      });
    return () => {
      cancelled = true;
    };
  }, [ministry?.id, token, eventPeoplePath, roles]);

  if (!ministry && !eventName) {
    return (
      <section className={styles.blocked} role="status" data-blocked="ministry">
        <h2>Ministério ainda não disponível nesta conta</h2>
        <p>Se você faz parte da equipe, peça à Secretaria para verificar seu acesso.</p>
      </section>
    );
  }

  function createRoster(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!lead || title.trim().length < 1 || !serviceAtLocal) return;
    onCreate?.({ title: title.trim(), serviceAtLocal });
  }

  return (
    <div data-surface={surface}>
      {notice && (
        <p className={styles.notice} role="status">
          {notice}
        </p>
      )}
      <section className={styles.card}>
        <h2>{eventName ?? ministry?.name}</h2>
        {ministry?.scheduleText && (
          <p>{ministry.scheduleText}</p>
        )}
        {surface === "louvor" && (
          <p className={styles.footnote} data-blocked="rehearsal">
            O calendário de ensaios ainda está indisponível.
          </p>
        )}
      </section>

      {rosters.length === 0 ? (
        <p className={styles.card} role="status">
          {eventName ? "Nenhuma escala cadastrada para este evento." : "Nenhuma escala cadastrada para este ministério."}
        </p>
      ) : (
        <div className={styles.schedule}>
          {rosters.map((roster) => {
            const rosterBlocks = blocksForRoster(blocks, roster.id);
            return (
              <article className={styles.roster} key={roster.id}>
                <div className={styles.rosterHeader}>
                  <div>
                    <h3>{roster.title}</h3>
                    <p className={styles.footnote}>{formatChurchDate(roster.serviceAt)}</p>
                  </div>
                  <span className={styles.badge}>{rosterStatusLabel[roster.status]}</span>
                </div>
                {surface === "louvor" && <RepertoireDesk rosterId={roster.id} />}
                {lead && roster.status !== "CLOSED" && roster.slots.length > 0 && (surface !== "event" || roster.ministryId) && <RosterPreviewPanel token={token} rosterId={roster.id} />}
                {roster.slots.map((slot) => (
                  <section className={styles.slot} key={slot.id}>
                    <div className={styles.slotHeader}>
                      <strong>{slot.roleLabel}</strong>
                      {slot.requiresCouple && <span className={styles.badge}>Exige casal</span>}
                    </div>
                    {(slot.sector || slot.zone || slot.side) && (
                      <p className={styles.footnote}>
                        {[slot.sector && `Setor ${slot.sector}`, slot.zone && `Zona ${slot.zone}`, slot.side && `Lado ${slot.side}`].filter(Boolean).join(" · ")}
                      </p>
                    )}
                    {slot.assignments.length === 0 && (
                      <p className={styles.footnote}>Nenhuma pessoa designada nesta função.</p>
                    )}
                    {slot.assignments.map((assignment) => {
                      const block = rosterBlocks.find(
                        (item) =>
                          item.personId === assignment.personId ||
                          item.personId === assignment.partnerPersonId,
                      );
                      const active =
                        assignment.status === "PENDING" || assignment.status === "CONFIRMED";
                      const showConflict = Boolean(block && active);
                      const others = block ? otherRosterTitles(block, roster.id) : [];
                      const canAnswer = canConfirmAssignment(
                        roles,
                        actorPersonId,
                        assignment.personId,
                      );
                      return (
                        <div
                          className={styles.assignment}
                          key={assignment.id}
                          data-conflict={showConflict ? "true" : "false"}
                        >
                          <span className={styles.person}>
                            {rosterPersonLabel(assignment.personName, "Pessoa escalada")}
                            {assignment.partnerPersonId
                              ? ` · ${rosterPersonLabel(assignment.partnerName, "Par na escala")}`
                              : ""}
                          </span>
                          <span className={styles.badge}>{assignmentStatusLabel[assignment.status]}</span>
                          {showConflict && (
                            <p className={styles.conflict} role="status">
                              {block?.internal
                                ? "Esta pessoa ocupa mais de uma posição neste dia."
                                : `Esta pessoa já está em outra posição neste dia${others.length ? `: ${others.join(", ")}` : ""}.`}
                            </p>
                          )}
                          {assignment.status === "PENDING" && canAnswer && (
                            <div className={styles.actions}>
                              <button type="button" className={styles.primary} disabled={busy} onClick={() => onConfirm(assignment.id)}>
                                Confirmar
                              </button>
                              <button type="button" className={styles.danger} disabled={busy} onClick={() => onDecline(assignment.id)}>
                                Recusar
                              </button>
                            </div>
                          )}
                          {lead && assignment.status !== "SUBSTITUTED" && (
                            <div className={styles.actions}>
                              <OpenWhatsAppLink
                                className={styles.ghost}
                                appearance="button"
                                invite={{
                                  personName: rosterPersonLabel(assignment.personName, "pessoa da escala"),
                                  ministryName: ministry?.name ?? eventName ?? "Equipe do evento",
                                  serviceLabel: `${roster.title} · ${formatChurchDate(roster.serviceAt)}`,
                                  roleLabel: slot.roleLabel,
                                }}
                              >
                                WhatsApp
                              </OpenWhatsAppLink>
                            </div>
                          )}
                          {canSubstituteAssignment(roles) &&
                            assignment.status !== "SUBSTITUTED" &&
                            roster.status !== "CLOSED" && (
                              <form
                                className={styles.form}
                                onSubmit={(event) => {
                                  event.preventDefault();
                                  const next = (replacement[assignment.id] ?? "").trim();
                                  if (!next) return;
                                  onSubstitute(assignment.id, next);
                                }}
                              >
                                <PersonField
                                  token={token}
                                  searchPath={eventPeoplePath}
                                  people={teamPeople}
                                  roles={roles}
                                  label="Pessoa substituta"
                                  value={replacement[assignment.id] ?? ""}
                                  onChange={(next) =>
                                    setReplacement((current) => ({
                                      ...current,
                                      [assignment.id]: next,
                                    }))
                                  }
                                />
                                <button type="submit" className={styles.ghost} disabled={busy}>
                                  Pedir substituição
                                </button>
                              </form>
                            )}
                        </div>
                      );
                    })}
                    {lead && roster.status !== "CLOSED" && (
                      <form
                        className={styles.form}
                        onSubmit={(event) => {
                          event.preventDefault();
                          const draft = assignDraft[slot.id] ?? { personId: "", partnerPersonId: "" };
                          if (!draft.personId.trim()) return;
                          onAssign(slot.id, draft.personId.trim(), draft.partnerPersonId.trim());
                          setAssignDraft((current) => ({
                            ...current,
                            [slot.id]: { personId: "", partnerPersonId: "" },
                          }));
                        }}
                      >
                        <PersonField
                          token={token}
                          searchPath={eventPeoplePath}
                          people={teamPeople}
                          roles={roles}
                          label="Designar pessoa nesta função"
                          value={assignDraft[slot.id]?.personId ?? ""}
                          onChange={(next) =>
                            setAssignDraft((current) => ({
                              ...current,
                              [slot.id]: {
                                personId: next,
                                partnerPersonId: current[slot.id]?.partnerPersonId ?? "",
                              },
                            }))
                          }
                        />
                        {slot.requiresCouple && (
                          <PersonField
                            token={token}
                            searchPath={eventPeoplePath}
                            people={teamPeople}
                            roles={roles}
                            label="Par, se a regra exigir"
                            value={assignDraft[slot.id]?.partnerPersonId ?? ""}
                            onChange={(next) =>
                              setAssignDraft((current) => ({
                                ...current,
                                [slot.id]: {
                                  personId: current[slot.id]?.personId ?? "",
                                  partnerPersonId: next,
                                },
                              }))
                            }
                          />
                        )}
                        <button
                          type="submit"
                          className={styles.primary}
                          disabled={busy || !(assignDraft[slot.id]?.personId ?? "").trim()}
                        >
                          Designar
                        </button>
                      </form>
                    )}
                  </section>
                ))}
                {lead && roster.status === "DRAFT" && (
                  <form
                    className={styles.form}
                    onSubmit={(event) => {
                      event.preventDefault();
                      const draft = roleDraft[roster.id] ?? { label: "", couple: false };
                      if (draft.label.trim().length < 1) return;
                      onAddSlot(roster.id, draft.label.trim(), draft.couple);
                      setRoleDraft((current) => ({
                        ...current,
                        [roster.id]: { label: "", couple: false },
                      }));
                    }}
                  >
                    <h3>Nova função neste horário</h3>
                    <label className={styles.form}>
                      Nome da função
                      <input
                        className={styles.field}
                        value={roleDraft[roster.id]?.label ?? ""}
                        onChange={(event) =>
                          setRoleDraft((current) => ({
                            ...current,
                            [roster.id]: {
                              label: event.target.value,
                              couple: current[roster.id]?.couple ?? false,
                            },
                          }))
                        }
                        required
                        maxLength={80}
                      />
                    </label>
                    <label className={styles.check}>
                      <input
                        type="checkbox"
                        checked={roleDraft[roster.id]?.couple ?? false}
                        onChange={(event) =>
                          setRoleDraft((current) => ({
                            ...current,
                            [roster.id]: {
                              label: current[roster.id]?.label ?? "",
                              couple: event.target.checked,
                            },
                          }))
                        }
                      />
                      Posição para casal
                    </label>
                    <button
                      type="submit"
                      className={styles.primary}
                      disabled={busy || (roleDraft[roster.id]?.label ?? "").trim().length < 1}
                    >
                      Adicionar função
                    </button>
                  </form>
                )}
                {lead && (
                  <div className={styles.actions}>
                    {roster.status === "DRAFT" && roster.slots.length > 0 && (
                      <button type="button" className={styles.primary} disabled={busy} onClick={() => onPublish(roster.id)}>
                        Publicar escala
                      </button>
                    )}
                    {roster.status === "PUBLISHED" && (
                      <button type="button" className={styles.ghost} disabled={busy} onClick={() => onClose(roster.id)}>
                        Fechar escala
                      </button>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {lead && onCreate && (
        <form className={`${styles.card} ${styles.form}`} onSubmit={createRoster}>
          <h2>Nova escala</h2>
          <div className={styles.formGrid}>
            <label>
              Título
              <input className={styles.field} value={title} onChange={(event) => setTitle(event.target.value)} required maxLength={140} />
            </label>
            <label>
              Data e horário
              <input
                className={styles.field}
                type="datetime-local"
                value={serviceAtLocal}
                onChange={(event) => setServiceAtLocal(event.target.value)}
                required
              />
            </label>
            <button type="submit" className={styles.primary} disabled={busy}>
              Registrar escala
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

function PersonField({
  token,
  searchPath,
  people,
  roles,
  label,
  value,
  onChange,
}: {
  token: string;
  searchPath?: string;
  people?: readonly PersonOption[];
  roles: readonly string[];
  label: string;
  value: string;
  onChange: (next: string) => void;
}) {
  if (searchPath || canSearchPersons(roles) || (people && people.length > 0)) {
    return (
      <PersonPicker
        token={token}
        searchPath={searchPath}
        options={!searchPath && !canSearchPersons(roles) ? people : undefined}
        roles={roles}
        label={label}
        value={value}
        onChange={onChange}
        placeholder="Buscar pelo nome"
        help={
          searchPath || canSearchPersons(roles)
            ? "Busque pelo nome da pessoa."
            : "Escolha alguém já vinculado a este ministério."
        }
      />
    );
  }
  return (
    <label className={styles.form}>
      {label}
      <input
        className={styles.field}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder="Buscar pessoa pelo nome (equipe ainda não carregada)"
        autoComplete="off"
        aria-describedby={undefined}
      />
      <small>Aguarde a lista da equipe ou peça à Secretaria para vincular integrantes.</small>
    </label>
  );
}
