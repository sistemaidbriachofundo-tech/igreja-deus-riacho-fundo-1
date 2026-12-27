"use client";

import { useCallback, useEffect, useState } from "react";
import {
  CULTS, CULT_LABELS, PATTERN_CODES, currentChurchMonth, formatOrganizationDate, moduleHref,
  organizationError, organizationRequest, qualificationCode, toggleValue,
  type Cult, type ModuleDetail, type MyOrganizationAccess, type PatternCode, type Person,
  type Position, type RosterDecision, type RosterPreview,
} from "../../lib/church-organization";
import { withBasePath } from "../../lib/paths";
import { Alert, Input, Loading, Select } from "../ui";
import { PageHeader } from "../ui/PageHeader";
import { AppNavLink, usePersonaAccess } from "../AppShell";
import ui from "../ui/ui.module.css";
import { Check, PeoplePicker, PersonSearch } from "./PeoplePicker";
import s from "./organization.module.css";

type Tab = "roster" | "team" | "rules";
const STATUS: Record<string, string> = {
  DRAFT: "Rascunho", MISSING: "Nova escala", PUBLISHED: "Publicada", CLOSED: "Encerrada",
  CANCELLED: "Cancelada", PENDING: "Aguardando confirmação", CONFIRMED: "Confirmada",
};

export function ModuleWorkspace() {
  const access = usePersonaAccess();
  const [selected, setSelected] = useState<string | null>(null);
  const [mine, setMine] = useState<MyOrganizationAccess>();
  const [error, setError] = useState("");
  const ready = access.kind === "ready";

  useEffect(() => {
    const sync = () => setSelected(new URLSearchParams(window.location.search).get("modulo") ?? "");
    sync();
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, []);

  useEffect(() => {
    if (!ready) return;
    let live = true;
    void organizationRequest<MyOrganizationAccess>("/me").then(
      result => { if (live) setMine(result); },
      issue => { if (live) setError(organizationError(issue)); },
    );
    return () => { live = false; };
  }, [ready]);

  if (!ready) return <PageHeader appearance="workspace" heading="h1" title="Meus módulos"
    description="Entre na sua conta para acessar os módulos sob sua responsabilidade."
    actions={access.kind === "pending" ? undefined : <a className={ui.workspacePrimary} href={withBasePath("/login/")}>Entrar</a>} />;

  if (selected) return <ModulePanel key={selected} id={selected} />;
  return <div className={s.page}>
    <PageHeader appearance="workspace" heading="h1" title="Meus módulos"
      description="Gerencie a equipe e as escalas dos módulos sob sua responsabilidade." />
    {error && <Alert appearance="workspace" tone="danger" title={error} />}
    {!mine && !error && <Loading label="Carregando módulos" />}
    {mine && (mine.modules.length ? <div className={s.grid}>{mine.modules.map(module =>
      <article className={s.card} key={module.id}>
        <div className={s.copy}><span className={s.badge}>{module.ministryName}</span><h2 style={{ marginTop: ".5rem" }}>{module.name}</h2>
          <p className={s.muted}>Padrão de escala: {module.pattern}</p></div>
        <div><AppNavLink className={ui.workspacePrimary} href={moduleHref(module.id)}>Abrir {module.name}</AppNavLink></div>
      </article>)}</div>
      : <section className={s.card}><p>Você não lidera nenhum módulo no momento.</p>
        {access.roles.includes("PLATFORM_ADMIN") && <div><AppNavLink className={ui.workspaceSecondary}
          href="/app/gestao-do-sistema/organizacao/">Configurar ministérios e módulos</AppNavLink></div>}
      </section>)}
  </div>;
}

function ModulePanel({ id }: { id: string }) {
  const [month, setMonth] = useState(currentChurchMonth);
  const [detail, setDetail] = useState<ModuleDetail>();
  const [tab, setTab] = useState<Tab>("roster");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const path = `/modules/${encodeURIComponent(id)}`;

  const load = useCallback(async () => {
    if (!month) return;
    const result = await organizationRequest<ModuleDetail>(`${path}?month=${encodeURIComponent(month)}`);
    setDetail(result);
  }, [path, month]);

  useEffect(() => {
    let live = true;
    if (!month) return;
    void organizationRequest<ModuleDetail>(`${path}?month=${encodeURIComponent(month)}`).then(
      result => { if (live) { setDetail(result); setError(""); } },
      issue => { if (live) { setDetail(undefined); setError(organizationError(issue)); } },
    );
    return () => { live = false; };
  }, [path, month]);

  async function run(action: () => Promise<unknown>, message: string) {
    if (busy) return false;
    setBusy(true); setError(""); setNotice("");
    try {
      await action();
      await load();
      setNotice(message);
      return true;
    } catch (issue) {
      setError(organizationError(issue));
      return false;
    } finally { setBusy(false); }
  }

  if (!detail) return <div className={s.page}>
    <PageHeader appearance="workspace" heading="h1" title="Módulo" />
    {error ? <Alert appearance="workspace" tone="danger" title={error} /> : <Loading label="Carregando módulo" />}
    <div><AppNavLink className={ui.workspaceSecondary} href="/app/meus-modulos/">Voltar aos módulos</AppNavLink></div>
  </div>;

  return <div className={s.page}>
    <PageHeader appearance="workspace" heading="h1" title={detail.name}
      description={`${detail.ministry.name} · Padrão de escala: ${detail.pattern.label}`}
      actions={<AppNavLink className={ui.workspaceSecondary}
        href={detail.permissions.admin ? "/app/gestao-do-sistema/organizacao/" : "/app/meus-modulos/"}>
        {detail.permissions.admin ? "Voltar à configuração" : "Voltar aos módulos"}</AppNavLink>} />
    <div className={s.tabs} role="group" aria-label="Seções do módulo">
      {([["roster", "Escalas"], ["team", "Liderança e equipe"], ["rules", "Funções e regras"]] as const).map(([key, label]) =>
        <button type="button" key={key} aria-pressed={tab === key} onClick={() => setTab(key)}>{label}</button>)}
    </div>
    {error && <Alert appearance="workspace" tone="danger" title={error} />}
    {notice && <Alert appearance="workspace" tone="success" title={notice} />}
    {tab === "roster" && <RosterPanel key={`${id}:${month}:${detail.updatedAt}`} detail={detail} path={path}
      month={month} setMonth={setMonth} run={run} busy={busy} />}
    {tab === "team" && <TeamPanel key={detail.updatedAt + detail.leaders.map(item => item.id).join(",")}
      detail={detail} path={path} run={run} busy={busy} />}
    {tab === "rules" && <RulesPanel key={detail.updatedAt} detail={detail} path={path} run={run} busy={busy} />}
  </div>;
}

type Run = (action: () => Promise<unknown>, message: string) => Promise<boolean>;
type PanelProps = { detail: ModuleDetail; path: string; run: Run; busy: boolean };

function TeamPanel({ detail, path, run, busy }: PanelProps) {
  const [leaders, setLeaders] = useState<Person[]>(detail.leaders);
  const leaderIds = leaders.map(person => person.id);
  const changed = [...leaderIds].sort().join(",") !== detail.leaders.map(person => person.id).sort().join(",");
  return <>
    <section className={s.card}>
      <h2>Liderança do módulo</h2>
      <p className={s.muted}>Cada líder acessa somente os módulos que lidera.</p>
      {detail.permissions.manageLeaders ? <>
        <PeoplePicker label="Líderes deste módulo" value={leaderIds} people={leaders} requireAccount={false} disabled={busy}
          onChange={(ids, added) => setLeaders(current => [
            ...current.filter(person => ids.includes(person.id)),
            ...(added ? [added] : []),
          ])} />
        <div><button type="button" className={ui.workspacePrimary} disabled={busy || !changed}
          onClick={() => void run(() => organizationRequest(`${path}/leaders`, "PUT", {
            personIds: leaderIds, expectedPersonIds: detail.leaders.map(person => person.id),
          }), "Liderança do módulo atualizada.")}>Salvar liderança</button></div>
      </> : <p>{detail.leaders.map(person => person.displayName).join(", ") || "Nenhum líder definido."}</p>}
    </section>
    <section className={s.card}>
      <h2>Equipe ({detail.members.length})</h2>
      {detail.permissions.manageTeam && <PersonSearch label="Adicionar integrante ao módulo" disabled={busy}
        exclude={detail.members.map(person => person.id)}
        onSelect={person => void run(() => organizationRequest(`${path}/members`, "POST", { action: "add", personId: person.id }),
          `${person.displayName} foi incluído(a) no módulo.`)} />}
      {detail.members.length ? <ul className={s.list}>{detail.members.map(person => <li className={s.row} key={person.id}>
        <div className={s.copy}><strong>{person.displayName}</strong>
          <span className={s.muted}>{Object.entries(detail.rules.qualifications)
            .filter(([, ids]) => ids.includes(person.id)).map(([code]) => code).join(", ") || "Sem habilitação específica"}</span></div>
        {detail.permissions.manageTeam && !detail.leaders.some(leader => leader.id === person.id) &&
          <button type="button" className={ui.workspaceQuiet} disabled={busy} aria-label={`Remover ${person.displayName} do módulo`}
            onClick={() => void run(() => organizationRequest(`${path}/members`, "POST", { action: "remove", personId: person.id }),
              "Integrante removido deste módulo.")}>Remover</button>}
      </li>)}</ul> : <p className={s.empty}>Nenhum integrante neste módulo.</p>}
    </section>
  </>;
}

function RulesPanel({ detail, path, run, busy }: PanelProps) {
  const [rules, setRules] = useState(() => structuredClone(detail.rules));
  const [override, setOverride] = useState(detail.override);
  const [cult, setCult] = useState<Cult>("sunday_morning");
  const [newQualification, setNewQualification] = useState("");
  const [pair, setPair] = useState<[string, string]>(["", ""]);
  const editable = detail.permissions.editRules || detail.permissions.manageTeam;
  const positions = rules.positions[cult] ?? [];
  const tags = [...new Set([
    ...Object.keys(rules.qualifications),
    ...Object.values(rules.positions).flatMap(rows => (rows ?? []).flatMap(row => row.qualification ? [row.qualification] : [])),
  ])];

  function updatePosition(index: number, patch: Partial<Position>) {
    setRules(current => ({
      ...current,
      positions: {
        ...current.positions,
        [cult]: (current.positions[cult] ?? []).map((row, i) => {
          if (i !== index) return row;
          const next = { ...row, ...patch };
          if (!next.qualification) delete next.qualification;
          return next;
        }),
      },
    }));
  }

  const memberOptions = [{ value: "", label: "Selecione" }, ...detail.members.map(person => ({ value: person.id, label: person.displayName }))];
  const nameOf = (id: string) => detail.members.find(person => person.id === id)?.displayName ?? "Integrante";
  const paired = new Set(rules.couples.flat());

  return <form className={s.page} onSubmit={event => {
    event.preventDefault();
    void run(() => organizationRequest(path, "PUT", {
      rules, expectedUpdatedAt: detail.updatedAt,
      ...(detail.permissions.admin ? { override } : {}),
    }), "Regras do módulo salvas.");
  }}>
    {detail.permissions.admin && <section className={s.card}>
      <h2>Padrão deste módulo</h2>
      <div className={s.grid}>
        <Select label="Padrão de escala" value={override.pattern ?? ""}
          options={[{ value: "", label: "Seguir o ministério" }, ...PATTERN_CODES.map(code => ({
            value: code, label: ({ LOUVOR: "Louvor", ATMOSFERA: "Atmosfera", ARTES: "Artes", GERAL: "Geral" })[code],
          }))]}
          onChange={event => setOverride(current => ({ ...current, pattern: (event.target.value || null) as PatternCode | null }))} />
        <Select label="Preenchimento da escala" value={override.manual === null ? "" : String(override.manual)}
          options={[
            { value: "", label: "Seguir o padrão de escala" },
            { value: "false", label: "Automático" },
            { value: "true", label: "Manual" },
          ]}
          onChange={event => setOverride(current => ({ ...current, manual: event.target.value === "" ? null : event.target.value === "true" }))} />
      </div>
    </section>}

    <fieldset className={s.fieldset} disabled={!editable || busy}>
      <section className={s.card}>
        <h2>Funções em cada culto</h2>
        <Select label="Culto" value={cult} options={CULTS.map(code => ({ value: code, label: CULT_LABELS[code] }))}
          onChange={event => setCult(event.target.value as Cult)} />
        {positions.length === 0 && <p className={s.empty}>Nenhuma função definida para este culto.</p>}
        {positions.map((position, index) => <div className={s.position} key={index}>
          <Input label="Função" required maxLength={100} value={position.label}
            onChange={event => updatePosition(index, { label: event.target.value })} />
          <Input label="Vagas" type="number" required min={0} max={30} value={position.count}
            onChange={event => updatePosition(index, { count: Number(event.target.value) })} />
          <Input label="Habilitação exigida" maxLength={40} value={position.qualification ?? ""}
            onChange={event => updatePosition(index, { qualification: event.target.value.toLowerCase() })}
            onBlur={event => updatePosition(index, { qualification: qualificationCode(event.target.value) })} />
          <button type="button" className={ui.workspaceQuiet} aria-label={`Remover função ${position.label || index + 1}`}
            onClick={() => setRules(current => ({ ...current, positions: { ...current.positions, [cult]: (current.positions[cult] ?? []).filter((_, i) => i !== index) } }))}>Remover</button>
          <Check label="Vaga para casal" checked={position.couple} onChange={couple => updatePosition(index, { couple })} />
        </div>)}
        <div className={s.actions}>
          <button type="button" className={ui.workspaceSecondary} disabled={positions.length >= 30}
            onClick={() => setRules(current => ({ ...current, positions: { ...current.positions, [cult]: [
              ...(current.positions[cult] ?? []),
              { label: detail.name, count: 1, couple: false, ...(detail.pattern.requiresQualification ? { qualification: qualificationCode(detail.name) || "geral" } : {}) },
            ] } }))}>Adicionar função</button>
          <button type="button" className={ui.workspaceQuiet}
            onClick={() => setRules(current => ({ ...current, positions: Object.fromEntries(
              CULTS.filter(code => code !== "special_event" || code === cult).map(code => [code, structuredClone(current.positions[cult] ?? [])])
                .concat(cult !== "special_event" && current.positions.special_event ? [["special_event", current.positions.special_event]] : []),
            ) }))}>Copiar para os cultos semanais</button>
        </div>
      </section>

      <section className={s.card}>
        <h2>Habilitações da equipe</h2>
        <p className={s.muted}>Marque quem pode exercer cada função que exige habilitação.</p>
        {tags.map(tag => <fieldset className={s.module} key={tag}>
          <legend>{tag}</legend>
          <div className={s.grid}>{detail.members.map(person => <Check key={person.id} label={person.displayName}
            checked={(rules.qualifications[tag] ?? []).includes(person.id)}
            onChange={checked => setRules(current => ({
              ...current,
              qualifications: { ...current.qualifications, [tag]: toggleValue(current.qualifications[tag] ?? [], person.id, checked) },
            }))} />)}</div>
          {!detail.members.length && <p className={s.muted}>Adicione integrantes na seção Liderança e equipe.</p>}
        </fieldset>)}
        <div className={s.grid}>
          <Input label="Nova habilitação" maxLength={40} value={newQualification} onChange={event => setNewQualification(event.target.value)} />
          <div className={s.actions} style={{ alignSelf: "end" }}><button type="button" className={ui.workspaceSecondary}
            disabled={!qualificationCode(newQualification)}
            onClick={() => {
              const code = qualificationCode(newQualification);
              setRules(current => ({ ...current, qualifications: { ...current.qualifications, [code]: current.qualifications[code] ?? [] } }));
              setNewQualification("");
            }}>Adicionar habilitação</button></div>
        </div>
      </section>

      <section className={s.card}>
        <h2>Casais</h2>
        {rules.couples.length > 0 && <ul className={s.list}>{rules.couples.map((couple, index) => <li className={s.row} key={couple.join(":")}>
          <span>{nameOf(couple[0])} e {nameOf(couple[1])}</span>
          <button type="button" className={ui.workspaceQuiet} onClick={() => setRules(current => ({
            ...current, couples: current.couples.filter((_, i) => i !== index),
          }))}>Remover casal</button>
        </li>)}</ul>}
        <div className={s.three}>
          <Select label="Primeira pessoa" value={pair[0]} options={memberOptions.filter(option => !paired.has(option.value))}
            onChange={event => setPair([event.target.value, pair[1]])} />
          <Select label="Segunda pessoa" value={pair[1]} options={memberOptions.filter(option => !paired.has(option.value) && option.value !== pair[0])}
            onChange={event => setPair([pair[0], event.target.value])} />
          <div className={s.actions} style={{ alignSelf: "end" }}><button type="button" className={ui.workspaceSecondary}
            disabled={!pair[0] || !pair[1] || pair[0] === pair[1]}
            onClick={() => { setRules(current => ({ ...current, couples: [...current.couples, [pair[0], pair[1]]] })); setPair(["", ""]); }}>Adicionar casal</button></div>
        </div>
      </section>

      <section className={s.card}>
        <h2>Limites do módulo</h2>
        {detail.pattern.overrideModuleLimits && <p className={s.muted}>A administração definiu que os limites do padrão {detail.pattern.label} valem para todos os módulos.</p>}
        <div className={s.grid}>
          <Input label="Intervalo mínimo entre escalas (dias)" type="number" min={0} max={60} required
            disabled={!detail.permissions.editRules || detail.pattern.overrideModuleLimits} value={rules.minIntervalDays}
            onChange={event => setRules(current => ({ ...current, minIntervalDays: Number(event.target.value) }))} />
          <Input label="Máximo de escalas por mês" type="number" min={1} max={31} required
            disabled={!detail.permissions.editRules || detail.pattern.overrideModuleLimits} value={rules.maxMonthlyAssignments}
            onChange={event => setRules(current => ({ ...current, maxMonthlyAssignments: Number(event.target.value) }))} />
          <Input label="Convites de substituição por vaga" type="number" min={0} max={5} required
            disabled={!detail.permissions.editRules} value={rules.substituteInviteLimit}
            onChange={event => setRules(current => ({ ...current, substituteInviteLimit: Number(event.target.value) }))} />
          <Input label="Prazo para responder à substituição (horas)" type="number" min={1} max={72} required
            disabled={!detail.permissions.editRules} value={rules.substituteInviteHours}
            onChange={event => setRules(current => ({ ...current, substituteInviteHours: Number(event.target.value) }))} />
        </div>
      </section>
      {editable && <div className={s.savebar}>
        <span className={s.muted}>As alterações valem para este módulo.</span>
        <button type="submit" className={ui.workspacePrimary}>{busy ? "Salvando…" : "Salvar regras do módulo"}</button>
      </div>}
    </fieldset>
  </form>;
}

function RosterPanel({ detail, path, run, busy, month, setMonth }: PanelProps & { month: string; setMonth: (month: string) => void }) {
  const [preview, setPreview] = useState<RosterPreview>();
  const [decisions, setDecisions] = useState<RosterDecision[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function generate(next: RosterDecision[] = decisions) {
    setLoading(true); setError("");
    try {
      const result = await organizationRequest<RosterPreview>(`${path}/roster/preview`, "POST", {
        month, ...(next.length ? { decisions: next } : {}),
      });
      setPreview(result);
      setDecisions(next);
    } catch (issue) { setError(organizationError(issue)); }
    finally { setLoading(false); }
  }

  function choose(slotId: string, personId: string, partnerPersonId?: string | null) {
    const next = [
      ...decisions.filter(decision => decision.slotId !== slotId),
      { slotId, personId: personId || null, ...(partnerPersonId ? { partnerPersonId } : {}), locked: true },
    ];
    void generate(next);
  }

  return <>
    <section className={s.card}>
      <div className={s.moduleHeader}>
        <h2>Escalas do mês</h2>
        <div className={s.actions}>
          <Input label="Mês" type="month" required value={month} onChange={event => { if (event.target.value) setMonth(event.target.value); }} />
        </div>
      </div>
      {detail.permissions.prepareRoster ? <div className={s.actions}>
        <button type="button" className={ui.workspacePrimary} disabled={loading || busy} onClick={() => void generate([])}>
          {loading ? "Gerando prévia…" : "Gerar prévia da escala"}</button>
        {preview && <button type="button" className={ui.workspaceSecondary} disabled={loading || busy}
          onClick={() => void run(async () => {
            await organizationRequest(`${path}/roster/save`, "POST", { month, fingerprint: preview.revision, decisions });
            setPreview(undefined); setDecisions([]);
          }, "Escala salva como rascunho.")}>Salvar escala</button>}
      </div> : <p className={s.muted}>A preparação das escalas deste módulo está com a liderança do ministério.</p>}
      {error && <Alert appearance="workspace" tone="danger" title={error} />}
      {preview && <div className={s.fieldset}>
        <h3>Prévia</h3>
        <p className={s.muted}>Confira ou altere as pessoas antes de salvar.</p>
        {!preview.rosters.length && <p className={s.empty}>Nenhum culto habilitado para este módulo no mês.</p>}
        {preview.rosters.map(roster => <article className={s.module} key={roster.id}>
          <div className={s.moduleHeader}><strong>{formatOrganizationDate(roster.serviceAt)}</strong>
            <span className={s.badge}>{STATUS[roster.status] ?? roster.status}</span></div>
          {roster.positions.map(position => {
            const options = position.candidates.map(candidate => ({
              value: candidate.personId,
              label: candidate.personName + (position.requiresCouple && candidate.partnerName ? ` e ${candidate.partnerName}` : ""),
            }));
            if (position.personId && !options.some(option => option.value === position.personId)) {
              options.unshift({
                value: position.personId,
                label: (position.personName ?? "Integrante") + (position.partnerName ? ` e ${position.partnerName}` : ""),
              });
            }
            return <div className={s.slot} key={position.slotId}>
              <div className={s.copy}><span>{position.roleLabel}</span>
                {!position.personId && position.openVacancy && <span className={s.muted}>{position.openVacancy}</span>}</div>
              {position.readOnly
                ? <span>{position.personName ?? "Vaga aberta"}{position.partnerName ? ` e ${position.partnerName}` : ""}</span>
                : <Select label={`${position.roleLabel} — ${formatOrganizationDate(roster.serviceAt)}`}
                  disabled={loading || busy} value={position.personId ?? ""}
                  options={[{ value: "", label: "Vaga aberta" }, ...options]}
                  onChange={event => {
                    const candidate = position.candidates.find(item => item.personId === event.target.value);
                    choose(position.slotId, event.target.value, candidate?.partnerPersonId);
                  }} />}
            </div>;
          })}
        </article>)}
      </div>}
    </section>

    <section className={s.card}>
      <h2>Escalas salvas</h2>
      {!detail.rosters.length && <p className={s.empty}>Nenhuma escala salva neste mês.</p>}
      {detail.rosters.map(roster => <article className={s.module} key={roster.id}>
        <div className={s.moduleHeader}>
          <div className={s.copy}><strong>{roster.title}</strong><span className={s.muted}>{formatOrganizationDate(roster.serviceAt)}</span></div>
          <div className={s.actions}><span className={s.badge}>{STATUS[roster.status] ?? roster.status}</span>
            {roster.status === "DRAFT" && detail.permissions.publishRoster &&
              <button type="button" className={ui.workspaceSecondary} disabled={busy}
                onClick={() => void run(() => organizationRequest(`${path}/roster/${encodeURIComponent(roster.id)}/publish`, "POST"),
                  "Escala publicada.")}>Publicar</button>}
          </div>
        </div>
        <ul className={s.list}>{roster.slots.map(slot => <li className={s.slot} key={slot.id}>
          <span>{slot.roleLabel}</span>
          <span>{slot.assignments.length ? slot.assignments.map(assignment =>
            `${assignment.name} (${STATUS[assignment.status] ?? assignment.status})`).join(", ") : "Vaga aberta"}</span>
        </li>)}</ul>
      </article>)}
    </section>
  </>;
}
