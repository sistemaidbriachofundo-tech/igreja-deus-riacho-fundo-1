"use client";

import { useState, type KeyboardEvent } from "react";
import { cashMonthBars, cashMovement } from "../../lib/rf1-layout";
import { MinistryEventScale } from "./MinistryEventScale";
import { RosterShowcase } from "./RosterShowcase";
import { withBasePath } from "../../lib/paths";
import type {
  ConversionResult,
  DeskReady,
  DeskResult,
  FormalRole,
  FinancePanel,
  MembershipChange,
} from "../../lib/ministry-desk";
import type {
  ActivityPanel,
  EscalaPanel,
} from "../../lib/ministry-presentation";
import {
  MINISTRY_TABS,
  activeFormalMembers,
  activityStatusLabel,
  formatChurchWhen,
  ministryHref,
  ministryPanelTitle,
  kairosRosterMinistry,
  louvorFunctionMinistry,
  servingShortcut,
  visibleSchedule,
  type MinistryTabId,
} from "../../lib/ministry-view";
import { MinistryMembershipCatalog } from "../MinistryMembershipCatalog";
import { MinistryLeadership } from "./MinistryLeadership";
import { AppNavLink, UIIcon } from "../AppShell";
import { PersonPortrait } from "../PersonPortrait";
import { PageHeader } from "../ui/PageHeader";
import ui from "../ui/ui.module.css";
import styles from "./ministry-home.module.css";

const ministryTabIcons = {
  visao: "home", integrantes: "people", escalas: "calendar", atividades: "activity", recursos: "layers",
} as const;

type Props = {
  token?: string | null;
  roles?: readonly string[];
  desk: DeskResult;
  escalas: EscalaPanel;
  activities: ActivityPanel;
  tab: MinistryTabId;
  escalaId?: string;
  eventId?: string;
  conversion: ConversionResult | null;
  convertingId: string | null;
  change: MembershipChange | null;
  pending: boolean;
  onSelect: (ministryId: string) => void;
  onTab: (tab: MinistryTabId) => void;
  onOpenEscala: (escalaId?: string) => void;
  onConvert: (interestId: string) => void;
  onAdmit: (personId: string, role: FormalRole) => void;
  onEnd: (membershipId: string) => void;
  onRefresh: () => void;
};

export function MinistryExperience(props: Props) {
  const { desk } = props;
  if (desk.kind === "ready") return <ReadyExperience {...props} desk={desk} />;
  return <StatusExperience {...props} />;
}

function StatusExperience({ desk, onSelect, onRefresh }: Props) {
  if (desk.kind === "denied") {
    const title = ministryPanelTitle(desk.ministry);
    return (
      <div className={styles.board} data-screen="ministerios">
        <PageHeader appearance="workspace" heading="h1" title={title} />
        <div className={styles.alert} role="alert" data-status="403">
          <strong>Esta conta não abre este ministério.</strong>
          <p>Integrantes, escalas e atividades ficam ocultos.</p>
        </div>
        <MinistryGrid
          ministries={desk.ministries}
          currentId=""
          onSelect={onSelect}
        />
        <button type="button" className={styles.secondary} onClick={onRefresh}>
          Consultar de novo
        </button>
      </div>
    );
  }

  const message =
    desk.kind === "unauthorized" ||
    desk.kind === "empty" ||
    desk.kind === "error"
      ? desk.message
      : "Não foi possível abrir os ministérios autorizados.";

  return (
    <div className={styles.board} data-screen="ministerios">
      <PageHeader appearance="workspace" heading="h1" title="Ministérios" />
      <div
        className={desk.kind === "empty" ? styles.note : styles.alert}
        role={desk.kind === "empty" ? "status" : "alert"}
      >
        <p>{message}</p>
      </div>
      <button type="button" className={styles.secondary} onClick={onRefresh}>
        Consultar de novo
      </button>
    </div>
  );
}

function ReadyExperience({
  token,
  roles,
  desk,
  escalas,
  activities,
  tab: requestedTab,
  escalaId,
  eventId,
  conversion,
  convertingId,
  change,
  pending,
  onSelect,
  onTab,
  onOpenEscala,
  onConvert,
  onAdmit,
  onEnd,
  onRefresh,
}: Props & { desk: DeskReady }) {
  const title = ministryPanelTitle(desk.ministry);
  const count =
    desk.membership.kind === "ready"
      ? activeFormalMembers(desk.membership.members).length
      : null;
  const schedule = visibleSchedule(desk);
  const leaders = leadershipOf(desk);
  const isAtmosfera = desk.ministry.slug === "atmosfera";
  const kairos = kairosRosterMinistry(desk.ministry.slug);
  const isLouvor = louvorFunctionMinistry(desk.ministry.slug);
  const shortcut = servingShortcut(desk.ministry.slug);
  const rosterPanel = escalas.kind === "ready" ? escalas : undefined;
  const moduleOnly = rosterPanel?.permissions?.scope === "modules";
  const tabs = moduleOnly ? MINISTRY_TABS.filter(item => item.id === "escalas" || item.id === "integrantes") : MINISTRY_TABS;
  const tab = tabs.some(item => item.id === requestedTab) ? requestedTab : "escalas";

  function onTabKey(event: KeyboardEvent<HTMLDivElement>) {
    const current = tabs.findIndex((item) => item.id === tab);
    if (current < 0) return;
    let next = current;
    if (event.key === "ArrowRight") next = (current + 1) % tabs.length;
    else if (event.key === "ArrowLeft")
      next = (current - 1 + tabs.length) % tabs.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = tabs.length - 1;
    else return;
    event.preventDefault();
    const id = tabs[next].id;
    onTab(id);
    document.getElementById(`ministry-tab-${id}`)?.focus();
  }

  return (
    <div className={styles.board} data-screen="ministerios">
      <PageHeader
        appearance="workspace"
        heading="h1"
        title={desk.ministry.name}
        description={desk.ministry.description || undefined}
        actions={!moduleOnly || desk.ministries.length > 1 ? (
          <div className={styles.ministryActions}>
          <AppNavLink className={ui.workspaceQuiet} href="/app/ministerios/">
            <UIIcon name="layers" size={16} /> Todos os ministérios
          </AppNavLink>
          <label className={styles.ministryPicker}>
            Acessar ministério
            <select
              value={desk.ministry.id}
              onChange={(event) => onSelect(event.target.value)}
            >
              {desk.ministries.map((ministry) => (
                <option key={ministry.id} value={ministry.id}>
                  {ministryPanelTitle(ministry)}
                </option>
              ))}
            </select>
          </label>
          </div>
        ) : undefined}
      />
      <article
        className={styles.panel}
        data-ministry={desk.ministry.id}
        aria-label={title}
      >
        <div
          className={`${ui.workspaceTabs} ${styles.tabs}`}
          role="tablist"
          aria-label={title}
          onKeyDown={onTabKey}
        >
          {tabs.map((item) => {
            const selected = item.id === tab;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                id={`ministry-tab-${item.id}`}
                aria-selected={selected}
                aria-controls={`ministry-panel-${item.id}`}
                tabIndex={selected ? 0 : -1}
                onClick={() => onTab(item.id)}
              >
                <span className={styles.tabIcon}><UIIcon name={ministryTabIcons[item.id]} size={18} /></span>
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        <div
          role="tabpanel"
          id={`ministry-panel-${tab}`}
          aria-labelledby={`ministry-tab-${tab}`}
          className={styles.tabPanel}
          data-tab={tab}
          tabIndex={0}
        >
          {tab === "visao" ? (
            <section className={styles.overview}>
              <ul className={styles.stats}>
                <li>
                  <span><UIIcon name="people" size={16} /> Integrantes formais</span>
                  <strong>
                    {count === null ? "Indisponível" : String(count)}
                  </strong>
                </li>
                <li>
                  <span><UIIcon name="mail" size={16} /> Interesses, sem vínculo</span>
                  <strong>{desk.interests.length}</strong>
                </li>
                <li>
                  <span><UIIcon name="calendar" size={16} /> Escalas deste ministério</span>
                  <strong>
                    {escalas.kind === "ready"
                      ? String(escalas.items.length)
                      : "—"}
                  </strong>
                </li>
              </ul>
              {desk.finance.kind === "ready" && (
                <MinistryCash finance={desk.finance} />
              )}
              <div className={styles.split}>
                <section>
                  <h2>Liderança</h2>
                  {token ? (
                    <MinistryLeadership
                      key={desk.ministry.id}
                      token={token}
                      ministryId={desk.ministry.id}
                      members={desk.membership.kind === "ready" ? desk.membership.members : []}
                      fallback={leaders}
                      onSaved={onRefresh}
                    />
                  ) : leaders.length === 0 ? (
                    <p>A liderança formal ainda não foi informada.</p>
                  ) : (
                    <ul className={styles.leaders}>
                      {leaders.map((leader) => (
                        <li key={`${leader.name}:${leader.role}`}>
                          <PersonPortrait name={leader.name} />
                          <span>
                            <strong>{leader.name}</strong>
                            <small>{leader.role}</small>
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                  <a
                    className={styles.textLink}
                    href={withBasePath(
                      ministryHref(desk.ministry.id, "integrantes"),
                    )}
                  >
                    Ver equipe completa
                  </a>
                </section>
                <section>
                  <h2>Encontro habitual</h2>
                  <p>
                    {schedule ??
                      "O perfil deste ministério ainda não informa horário."}
                  </p>
                  {desk.ministry.participationInfo ? (
                    <p>{desk.ministry.participationInfo}</p>
                  ) : null}
                </section>
              </div>
              {shortcut && (
                <div className={styles.shortcuts}>
                  <a
                    className={ui.workspaceSecondary}
                    href={withBasePath(shortcut.href)}
                  >
                    {shortcut.label}
                  </a>
                </div>
              )}
            </section>
          ) : null}

          {tab === "integrantes" ? (
            <MinistryMembershipCatalog
              token={token}
              roles={roles}
              desk={desk}
              conversion={conversion}
              convertingId={convertingId}
              change={change}
              pending={pending}
              onConvert={onConvert}
              onAdmit={onAdmit}
              onEnd={onEnd}
              rosterModules={isAtmosfera || moduleOnly || rosterPanel?.modules?.length ? rosterPanel?.modules ?? [] : undefined}
              rosterItems={isAtmosfera || moduleOnly || rosterPanel?.modules?.length ? rosterPanel?.items : undefined}
              manageRosterModules={rosterPanel?.permissions?.manageModuleMemberships}
              moduleOnly={moduleOnly}
              onModulesSaved={onRefresh}
            />
          ) : null}

          {tab === "escalas" ? (
            <>
            {token && eventId ? (
              <MinistryEventScale
                token={token}
                ministryId={desk.ministry.id}
                ministryName={desk.ministry.name}
                eventId={eventId}
                roles={roles ?? []}
                actorPersonId=""
              />
            ) : null}
            <RosterShowcase
              key={desk.ministry.id}
              ministryId={desk.ministry.id}
              ministryName={desk.ministry.name}
              panel={escalas}
              escalaId={escalaId}
              shortcut={shortcut}
              volunteerPortal={isAtmosfera}
              kairos={kairos}
              louvor={isLouvor}
              memberCount={count}
              onOpen={onOpenEscala}
              actions={token ? {
                token,
                ministryId: desk.ministry.id,
                members: desk.membership.kind === "ready" ? desk.membership.members.filter(member => member.status === "ATIVO") : [],
                onRefresh,
                onOpen: onOpenEscala,
              } : undefined}
            />
            </>
          ) : null}

          {tab === "atividades" ? (
            <ActivityList panel={activities} schedule={schedule} ministryId={desk.ministry.id} />
          ) : null}

          {tab === "recursos" ? (
            <MinistryCash finance={desk.finance} />
          ) : null}
        </div>
      </article>
    </div>
  );
}

function MinistryGrid({
  ministries,
  currentId,
  onSelect,
}: {
  ministries: DeskReady["ministries"];
  currentId: string;
  onSelect: (ministryId: string) => void;
}) {
  if (ministries.length === 0) return null;
  return (
    <ul className={styles.grid}>
      {ministries.map((ministry) => {
        const current = ministry.id === currentId;
        const title = ministryPanelTitle(ministry);
        return (
          <li key={ministry.id}>
            <a
              href={withBasePath(ministryHref(ministry.id))}
              aria-current={current ? "page" : undefined}
              className={current ? styles.cardCurrent : styles.card}
              onClick={(event) => {
                if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                event.preventDefault();
                onSelect(ministry.id);
              }}
            >
              <span className={styles.catalogIcon}><UIIcon name="family" size={19} /></span>
              <strong>{title}</strong>
              <UIIcon name="arrow" size={16} />
            </a>
          </li>
        );
      })}
    </ul>
  );
}

function leadershipOf(desk: DeskReady): Array<{ name: string; role: string }> {
  if (desk.ministry.leaderPersonId) {
    const members = desk.membership.kind === "ready" ? desk.membership.members : [];
    const name = desk.ministry.leaderName || members.find(member => member.personId === desk.ministry.leaderPersonId)?.displayName;
    return [
      ...(name ? [{ name, role: "Líder do ministério" }] : []),
      ...members
        .filter(member => member.status === "ATIVO" && member.role === "COORDENADOR" && member.personId !== desk.ministry.leaderPersonId)
        .map(member => ({ name: member.displayName, role: "Coordenação" })),
    ];
  }
  if (desk.membership.kind === "ready") {
    const leaders = desk.membership.members.filter(
      (member) => member.status !== "ENCERRADO" && (member.role === "LIDER" || member.role === "COORDENADOR"),
    );
    if (leaders.length) {
      return leaders.map((member) => ({ name: member.displayName, role: member.role === "LIDER" ? "Liderança" : "Coordenação" }));
    }
  }
  return (desk.ministry.leadership ?? []).map((leader) => ({
    name: leader.displayName,
    role: leader.roleTitle,
  }));
}

function ActivityList({ panel, schedule, ministryId }: { panel: ActivityPanel; schedule: string | null; ministryId: string }) {
  return (
    <div className={styles.stack}>
      <article className={styles.escala}>
        <h2>Encontro habitual</h2>
        <p>{schedule ?? "O perfil deste ministério ainda não informa horário."}</p>
      </article>
      {panel.kind === "ready" ? (
        panel.items.length === 0 ? (
          <p className={styles.note}>Nenhum evento associado a este ministério.</p>
        ) : (
          panel.items.map((activity) => (
            <article key={activity.id} className={styles.escala}>
              <header>
                <h2>{activity.name}</h2>
                <span>{activityStatusLabel(activity.status)}</span>
              </header>
              <p>{formatChurchWhen(activity.startsAt)}</p>
              {activity.locationText ? <p>{activity.locationText}</p> : null}
              <a className={ui.workspaceSecondary} href={withBasePath(ministryHref(ministryId, "escalas", undefined, activity.id))}>
                Escala deste ministério no evento
              </a>
            </article>
          ))
        )
      ) : (
        <p className={styles.note} role="status">
          {panel.kind === "hidden" ? "As atividades deste ministério não foram consultadas." : panel.message}
        </p>
      )}
    </div>
  );
}

function kindLabel(kind: "entrada" | "despesa" | "transferencia" | "estorno") {
  if (kind === "entrada") return "Entrada";
  if (kind === "despesa") return "Despesa";
  if (kind === "estorno") return "Estorno";
  return "Transferência";
}

function MinistryCash({ finance }: { finance: FinancePanel }) {
  const [month, setMonth] = useState("");
  const currency = new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
  const movement = finance.kind === "ready"
    ? cashMovement({ balanceCents: finance.balanceCents, incomeCents: finance.incomeCents, expenseCents: finance.expenseCents })
    : null;
  const bars = finance.kind === "ready" ? cashMonthBars(finance.entries) : [];
  const entries = finance.kind === "ready"
    ? finance.entries.filter(entry => !month || entry.entryDate.startsWith(month))
    : [];
  const peak = Math.max(1, ...bars.flatMap(bar => [bar.incomeCents, bar.expenseCents]));
  return (
    <section className={styles.cash} aria-labelledby="caixa-title">
      <h2 id="caixa-title"><UIIcon name="wallet" size={20} /> Caixa do ministério</h2>
      {finance.kind === "ready" && movement ? (
        <ul className={styles.stats}>
          <li data-cash-net={movement.netCents} data-cash-reconciled="false">
            <span>Movimento líquido</span>
            <strong>{currency.format(movement.netCents / 100)}</strong>
          </li>
          <li data-cash-balance={movement.balanceCents}>
            <span>Saldo em caixa</span>
            <strong>{currency.format(movement.balanceCents / 100)}</strong>
          </li>
          <li>
            <span>Entradas</span>
            <strong>{currency.format(finance.incomeCents / 100)}</strong>
          </li>
          <li>
            <span>Despesas</span>
            <strong>{currency.format(finance.expenseCents / 100)}</strong>
          </li>
        </ul>
      ) : null}
      {bars.length > 0 && <div className={styles.cashChart} aria-label="Receitas e despesas por mês">
        {bars.map(bar => <button key={bar.month} type="button" aria-pressed={month === bar.month}
          onClick={() => setMonth(current => current === bar.month ? "" : bar.month)}>
          <span>{bar.month}</span>
          <i style={{ width: `${Math.round((100 * bar.incomeCents) / peak)}%` }} data-kind="entrada" />
          <i style={{ width: `${Math.round((100 * bar.expenseCents) / peak)}%` }} data-kind="despesa" />
        </button>)}
      </div>}
      {finance.kind === "ready" && finance.balanceCents !== finance.incomeCents - finance.expenseCents && (
        <p>
          O saldo em caixa soma só as contas 1.1 aprovadas neste centro de custo e neste período.
          Entradas e despesas vêm das contas de receita e despesa. A diferença não foi transformada em saldo.
        </p>
      )}
      {finance.kind === "ready" ? (
        <div className={styles.statement}>
          <h3>Extrato</h3>
          {entries.length === 0 ? (
            <p>Nenhum lançamento aprovado neste período.</p>
          ) : (
            <ul>
              {entries.map((entry) => (
                <li key={entry.id}>
                  <span>{entry.entryDate.split("-").reverse().join("/")}</span>
                  <span>{entry.description}</span>
                  <span>{kindLabel(entry.kind)}</span>
                  <strong>{currency.format(entry.amountCents / 100)}</strong>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : (
        <p>
          {finance.kind === "denied"
            ? "Seu perfil não tem acesso ao caixa."
            : finance.kind === "unconfigured"
              ? "A Tesouraria ainda precisa configurar o centro de custo deste ministério."
              : "Não foi possível consultar o saldo do ministério."}
        </p>
      )}
    </section>
  );
}
