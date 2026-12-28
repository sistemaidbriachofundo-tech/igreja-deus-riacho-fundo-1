"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  CULTS, CULT_LABELS, FUNCTION_CODES, PATTERN_CODES, ROLE_LABELS, formatOrganizationDate, moduleHref,
  organizationError, organizationRequest, toggleValue,
  type Classification, type FunctionCode, type OrganizationConfig, type OrganizationOverview,
  type PatternCode, type Person, type RosterPattern,
} from "../../lib/church-organization";
import { withBasePath } from "../../lib/paths";
import { Alert, Input, Loading, Select } from "../ui";
import { PageHeader } from "../ui/PageHeader";
import { AppNavLink, usePersonaAccess } from "../AppShell";
import ui from "../ui/ui.module.css";
import { Check, PeoplePicker } from "./PeoplePicker";
import s from "./organization.module.css";

type Tab = "structure" | "rosters" | "functions";
type Suggestion = { name: string; parent: "louvor" | "artes"; selected: boolean };

const normalize = (value: string) => value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().trim();

export function OrganizationAdmin() {
  const access = usePersonaAccess();
  const allowed = access.kind === "ready" && access.roles.includes("PLATFORM_ADMIN");
  const [data, setData] = useState<OrganizationOverview>();
  const [draft, setDraft] = useState<OrganizationConfig>();
  const [people, setPeople] = useState<Person[]>([]);
  const [tab, setTab] = useState<Tab>("structure");
  const [pattern, setPattern] = useState<PatternCode>("LOUVOR");
  const [fn, setFn] = useState<FunctionCode>("service_order");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [newModule, setNewModule] = useState({ ministryId: "", name: "" });

  const accept = useCallback((next: OrganizationOverview) => {
    setData(next);
    setDraft(structuredClone(next.config));
    setPeople(current => [...next.people, ...current.filter(person => !next.people.some(item => item.id === person.id))]);
  }, []);

  const load = useCallback(async () => {
    setError("");
    try {
      const next = await organizationRequest<OrganizationOverview>();
      accept(next);
      setSuggestions(current => current.length ? current : next.suggestedModules.map(item => ({ ...item, selected: true })));
    } catch (issue) { setError(organizationError(issue)); }
  }, [accept]);

  useEffect(() => { if (allowed) void load(); }, [allowed, load]);

  const dirty = Boolean(data && draft && JSON.stringify(data.config) !== JSON.stringify(draft));
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  function edit(change: (config: OrganizationConfig) => void) {
    setDraft(current => {
      if (!current) return current;
      const next = structuredClone(current);
      change(next);
      return next;
    });
    setNotice("");
  }

  async function run(action: () => Promise<string>) {
    if (busy) return;
    setBusy(true); setError(""); setNotice("");
    try { setNotice(await action()); }
    catch (issue) { setError(organizationError(issue)); }
    finally { setBusy(false); }
  }

  function save() {
    if (!data || !draft) return;
    void run(async () => {
      const next = await organizationRequest<OrganizationOverview>("", "PUT", { config: draft, revision: data.revision });
      accept(next);
      return "Configuração salva. O sistema já está usando os novos valores.";
    });
  }

  if (!allowed) return <PageHeader appearance="workspace" heading="h1" title="Ministérios, módulos e funções"
    description="Entre com o perfil de administrador da igreja para configurar a congregação."
    actions={access.kind === "anonymous" || access.kind === "preview"
      ? <a className={ui.workspacePrimary} href={withBasePath("/login/")}>Entrar</a> : undefined} />;

  const header = <PageHeader appearance="workspace" heading="h1" title="Ministérios, módulos e funções"
    description="Organize os ministérios, defina os padrões de escala e escolha quem executa cada função do sistema."
    actions={<AppNavLink className={ui.workspaceSecondary} href="/app/gestao-do-sistema/">Voltar à Gestão do Sistema</AppNavLink>} />;

  if (!data || !draft) return <div className={s.page}>{header}
    {error ? <><Alert appearance="workspace" tone="danger" title={error} />
      <div><button type="button" className={ui.workspaceSecondary} onClick={() => void load()}>Tentar novamente</button></div></>
      : <Loading label="Carregando configuração" />}
  </div>;

  const patternOptions = PATTERN_CODES.map(code => ({ value: code, label: draft.patterns[code].label }));
  const absorbed = (ministry: OrganizationOverview["ministries"][number]) => {
    const value = classification(ministry);
    return value.kind === "MINISTRY" && value.keepIndependent !== true && Boolean(ministry.representedBy);
  };
  const actual = data.ministries.filter(ministry => classification(ministry).kind === "MINISTRY" && !absorbed(ministry));
  const previousModules = data.ministries.filter(ministry => absorbed(ministry));
  const legacy = data.ministries.filter(ministry => classification(ministry).kind === "SYSTEM_FUNCTION");
  const currentPattern = draft.patterns[pattern];
  const setPatternValue = <K extends keyof RosterPattern>(key: K, value: RosterPattern[K]) =>
    edit(config => { config.patterns[pattern][key] = value; });
  const currentFunction = draft.functions[fn];
  const remember = (person?: Person) => {
    if (person) setPeople(current => current.some(item => item.id === person.id) ? current : [...current, person]);
  };
  const missingStructure = !data.ministries.some(item => item.slug === "louvor") ||
    !data.ministries.some(item => item.slug === "artes") ||
    data.suggestedModules.some(item => !data.ministries.some(ministry =>
      ministry.modules.some(module => normalize(module.name) === normalize(item.name))));
  const separate = data.ministries.filter(ministry =>
    data.suggestedModules.some(item => normalize(item.name) === normalize(ministry.name)));

  function classification(ministry: OrganizationOverview["ministries"][number]): Classification {
    return draft!.ministries[ministry.id] ?? ministry.classification;
  }

  function renderPreviousModule(ministry: OrganizationOverview["ministries"][number]) {
    const value = classification(ministry);
    const represented = ministry.representedBy;
    return <article className={s.card} key={ministry.id} aria-label={`Cadastro anterior de ${ministry.name}`}>
      <div className={s.moduleHeader}>
        <div className={s.copy}><h3>{ministry.name}</h3>
          <p className={s.muted}>{represented
            ? `${ministry.name} agora é o módulo ${represented.moduleName} de ${represented.ministryName}. O cadastro e as escalas anteriores foram preservados.`
            : "Cadastro anterior preservado."}</p></div>
        <span className={s.badge}>Módulo</span>
      </div>
      <Select label={`Cadastro de ${ministry.name}`} value={value.keepIndependent ? "independent" : "module"}
        options={[
          { value: "module", label: represented ? `Continuar como módulo de ${represented.ministryName}` : "Continuar como módulo" },
          { value: "independent", label: "Manter como ministério independente" },
        ]}
        onChange={event => edit(config => {
          config.ministries[ministry.id] = {
            ...value, kind: "MINISTRY", systemFunction: null,
            keepIndependent: event.target.value === "independent",
          };
        })} />
      {represented && !dirty && <div className={s.actions}>
        <AppNavLink className={ui.workspaceSecondary} href={moduleHref(represented.moduleId)}>Abrir {represented.moduleName}</AppNavLink>
      </div>}
    </article>;
  }

  function renderMinistry(ministry: OrganizationOverview["ministries"][number]) {
    const value = classification(ministry);
    const update = (patch: Partial<Classification>) => edit(config => {
      config.ministries[ministry.id] = { ...value, ...patch };
    });
    return <article className={s.card} key={ministry.id} aria-label={ministry.name}>
      <div className={s.moduleHeader}>
        <div className={s.copy}><h3>{ministry.name}</h3>
          <p className={s.muted}>{value.kind === "MINISTRY"
            ? `Liderança do ministério: ${ministry.leader?.displayName ?? "não definida"}`
            : "Cadastro anterior preservado como função do sistema."}</p></div>
        <span className={s.badge}>{ministry.archived ? "Arquivado" : value.kind === "MINISTRY" ? "Ministério" : "Função do sistema"}</span>
      </div>
      <div className={s.three}>
        <Select label={`Classificação de ${ministry.name}`} value={value.kind}
          options={[{ value: "MINISTRY", label: "Ministério" }, { value: "SYSTEM_FUNCTION", label: "Função do sistema" }]}
          onChange={event => {
            const kind = event.target.value as Classification["kind"];
            update({ kind, systemFunction: kind === "SYSTEM_FUNCTION" ? value.systemFunction ?? "events" : null });
          }} />
        {value.kind === "MINISTRY" ? <>
          <Select label={`Padrão de escala de ${ministry.name}`} value={value.pattern} options={patternOptions}
            onChange={event => update({ pattern: event.target.value as PatternCode })} />
          <Select label={`Limite semanal de ${ministry.name}`}
            value={typeof value.weekBlock === "boolean" ? String(value.weekBlock) : ""}
            options={[
              { value: "", label: "Seguir o padrão de escala" },
              { value: "true", label: "Uma escala por pessoa na semana" },
              { value: "false", label: "Permitir mais de uma na semana" },
            ]}
            onChange={event => update({ weekBlock: event.target.value === "" ? null : event.target.value === "true" })} />
        </> : <Select label={`Função correspondente a ${ministry.name}`} value={value.systemFunction ?? "events"}
          options={FUNCTION_CODES.map(code => ({ value: code, label: draft!.functions[code].label }))}
          onChange={event => update({ systemFunction: event.target.value as FunctionCode })} />}
      </div>
      {value.kind === "MINISTRY" && (ministry.modules.length ? <ul className={s.list}>{ministry.modules.map(module =>
        <li className={s.row} key={module.id}>
          <div className={s.copy}><strong>{module.name}</strong>
            <span className={s.muted}>
              {module.leaders.length ? `Liderança: ${module.leaders.map(leader => leader.displayName).join(", ")}` : "Sem líder de módulo"}
              {" · "}{module.memberCount} {module.memberCount === 1 ? "integrante" : "integrantes"}
            </span></div>
          <div className={s.actions}>
            <Select label={`Padrão de ${module.name}`} value={draft!.modules[module.id]?.pattern ?? ""}
              options={[{ value: "", label: `Padrão do ministério (${draft!.patterns[value.pattern].label})` }, ...patternOptions]}
              onChange={event => edit(config => {
                config.modules[module.id] = {
                  pattern: (event.target.value || null) as PatternCode | null,
                  manual: config.modules[module.id]?.manual ?? null,
                };
              })} />
            {!dirty && <AppNavLink className={ui.workspaceSecondary} href={moduleHref(module.id)}>Abrir {module.name}</AppNavLink>}
          </div>
        </li>)}</ul> : <p className={s.muted}>Este ministério ainda não tem módulos.</p>)}
    </article>;
  }

  function initialize(event: FormEvent) {
    event.preventDefault();
    void run(async () => {
      const result = await organizationRequest<{ createdMinistries: number; createdModules: number }>("/initialize", "POST", {
        modules: suggestions.filter(item => item.selected).map(({ name, parent }) => ({ name, parent })),
      });
      await load();
      return `Estrutura atualizada: ${result.createdMinistries} ministério(s) e ${result.createdModules} módulo(s) criado(s).`;
    });
  }

  const numberField = (label: string, value: number, min: number, max: number, change: (value: number) => void) =>
    <Input label={label} type="number" required min={min} max={max} step={1} value={Number.isFinite(value) ? value : ""}
      onChange={event => change(event.target.value === "" ? Number.NaN : Number(event.target.value))} />;

  return <div className={s.page}>
    {header}
    <div className={s.tabs} role="group" aria-label="Seções da configuração">
      {([["structure", "Ministérios e módulos"], ["rosters", "Padrões de escala"], ["functions", "Funções do sistema"]] as const)
        .map(([id, label]) => <button type="button" key={id} aria-pressed={tab === id} onClick={() => setTab(id)}>{label}</button>)}
    </div>
    {error && <Alert appearance="workspace" tone="danger" title={error} />}
    {notice && <Alert appearance="workspace" tone="success" title={notice} />}
    {!data.revision && <Alert appearance="workspace" tone="info" title="Salve esta configuração para ativar as regras do painel.">
      Até a primeira gravação, as escalas seguem as regras anteriores. Os valores abaixo são os padrões iniciais.
    </Alert>}

    <fieldset className={s.fieldset} disabled={busy}>
      {tab === "structure" && <>
        <details className={s.card} open={missingStructure}>
          <summary>Preparar Louvor e Artes</summary>
          <form className={s.fieldset} onSubmit={initialize} style={{ marginTop: ".85rem" }}>
            <p className={s.muted}>Cria Louvor e Artes e os módulos selecionados. Ministérios e módulos existentes são mantidos. Escolha em qual ministério cada módulo ficará.</p>
            <ul className={s.list}>{suggestions.map((item, index) => <li key={item.name} className={s.grid}>
              <Check label={item.name} checked={item.selected} onChange={checked =>
                setSuggestions(current => current.map((row, i) => i === index ? { ...row, selected: checked } : row))} />
              <Select label={`Ministério de ${item.name}`} value={item.parent} disabled={!item.selected}
                options={[{ value: "louvor", label: "Louvor" }, { value: "artes", label: "Artes" }]}
                onChange={event => setSuggestions(current => current.map((row, i) =>
                  i === index ? { ...row, parent: event.target.value as "louvor" | "artes" } : row))} />
            </li>)}</ul>
            {separate.length > 0 && <Alert appearance="workspace" tone="info"
              title={`Já existem cadastros independentes: ${separate.map(item => item.name).join(", ")}.`}>
              Esses cadastros e suas escalas serão preservados. Depois da criação, eles deixam de aparecer como ministérios e passam a ser os módulos correspondentes, salvo se a administração mantiver o cadastro independente.
            </Alert>}
            <div className={s.actions}><button type="submit" className={ui.workspacePrimary} disabled={dirty}>Criar estrutura selecionada</button>
              {dirty && <span className={s.muted}>Salve ou descarte as alterações antes de criar módulos.</span>}</div>
          </form>
        </details>

        <section className={s.card}>
          <h2>Adicionar módulo</h2>
          <form className={s.three} onSubmit={event => {
            event.preventDefault();
            void run(async () => {
              await organizationRequest("/modules", "POST", newModule);
              setNewModule(current => ({ ...current, name: "" }));
              await load();
              return "Módulo criado.";
            });
          }}>
            <Select label="Ministério" required value={newModule.ministryId}
              options={[{ value: "", label: "Selecione" }, ...actual.filter(item => !item.archived).map(item => ({ value: item.id, label: item.name }))]}
              onChange={event => setNewModule(current => ({ ...current, ministryId: event.target.value }))} />
            <Input label="Nome do módulo" required maxLength={100} value={newModule.name}
              onChange={event => setNewModule(current => ({ ...current, name: event.target.value }))} />
            <div className={s.actions} style={{ alignSelf: "end" }}>
              <button type="submit" className={ui.workspaceSecondary} disabled={dirty || !newModule.ministryId || !newModule.name.trim()}>Adicionar módulo</button>
            </div>
          </form>
        </section>
        {actual.map(renderMinistry)}
        {previousModules.length > 0 && <details className={s.card} open>
          <summary>Cadastros anteriores convertidos em módulos ({previousModules.length})</summary>
          <div className={s.fieldset} style={{ marginTop: ".85rem" }}>{previousModules.map(renderPreviousModule)}</div>
        </details>}
        {legacy.length > 0 && <details className={s.card}>
          <summary>Cadastros anteriores convertidos em funções ({legacy.length})</summary>
          <div className={s.fieldset} style={{ marginTop: ".85rem" }}>{legacy.map(renderMinistry)}</div>
        </details>}
      </>}

      {tab === "rosters" && <>
        <section className={s.card}>
          <div className={s.moduleHeader}>
            <h2>Padrões de escala</h2>
            <div className={s.tabs} role="group" aria-label="Padrão de escala">{PATTERN_CODES.map(code =>
              <button type="button" key={code} aria-pressed={pattern === code} onClick={() => setPattern(code)}>{draft.patterns[code].label}</button>)}</div>
          </div>
          <Input label="Nome do padrão" required maxLength={160} value={currentPattern.label}
            onChange={event => setPatternValue("label", event.target.value)} />
          <fieldset className={s.fieldset}><legend>Distribuição das pessoas</legend>
            <div className={s.grid}>
              <Check label="Exigir habilitação específica para cada função" checked={currentPattern.requiresQualification}
                onChange={value => setPatternValue("requiresQualification", value)} />
              <Check label="Limitar cada pessoa a uma escala por semana" checked={currentPattern.weekBlock}
                onChange={value => setPatternValue("weekBlock", value)} />
              <Check label="Evitar pessoas da mesma família no mesmo dia" checked={currentPattern.familySameDayBlock}
                onChange={value => setPatternValue("familySameDayBlock", value)} />
              <Check label="Respeitar a disponibilidade dos integrantes" checked={currentPattern.respectAvailability}
                onChange={value => setPatternValue("respectAvailability", value)} />
              <Check label="Preencher as escalas manualmente" checked={currentPattern.manual}
                onChange={value => setPatternValue("manual", value)} />
              <Check label="Aplicar estes limites a todos os módulos deste padrão" checked={currentPattern.overrideModuleLimits}
                onChange={value => setPatternValue("overrideModuleLimits", value)} />
            </div>
            <div className={s.three}>
              {numberField("Intervalo mínimo entre escalas (dias)", currentPattern.minIntervalDays, 0, 60, value => setPatternValue("minIntervalDays", value))}
              {numberField("Máximo de escalas por mês", currentPattern.maxMonthlyAssignments, 1, 31, value => setPatternValue("maxMonthlyAssignments", value))}
              <Select label="Pesquisa mensal de disponibilidade" value={currentPattern.survey}
                options={[
                  { value: "ALWAYS", label: "Exigir resposta de cada integrante" },
                  { value: "IF_RESPONSES", label: "Exigir quando houver respostas no mês" },
                  { value: "NEVER", label: "Não exigir resposta" },
                ]}
                onChange={event => setPatternValue("survey", event.target.value as RosterPattern["survey"])} />
            </div>
          </fieldset>
          <fieldset className={s.fieldset}><legend>Cultos em que este padrão gera escalas</legend>
            <div className={s.grid}>{CULTS.map(cult => <Check key={cult} label={CULT_LABELS[cult]}
              checked={currentPattern.cultTypes.includes(cult)}
              onChange={checked => setPatternValue("cultTypes", toggleValue(currentPattern.cultTypes, cult, checked))} />)}</div>
          </fieldset>
          <fieldset className={s.fieldset}><legend>Permissões do líder de módulo</legend>
            <p className={s.muted}>O líder de módulo acessa somente os módulos sob sua responsabilidade.</p>
            <div className={s.grid}>
              <Check label="Preparar a escala do próprio módulo" checked={currentPattern.moduleLeadersPrepare}
                onChange={value => setPatternValue("moduleLeadersPrepare", value)} />
              <Check label="Publicar a escala do próprio módulo" checked={currentPattern.moduleLeadersPublish}
                onChange={value => setPatternValue("moduleLeadersPublish", value)} />
              <Check label="Gerenciar a equipe do próprio módulo" checked={currentPattern.moduleLeadersManageTeam}
                onChange={value => setPatternValue("moduleLeadersManageTeam", value)} />
            </div>
          </fieldset>
        </section>
        <section className={s.card}>
          <h2>Horários dos cultos</h2>
          <p className={s.muted}>Horário de Brasília usado para gerar novas escalas. Escalas já criadas mantêm o horário registrado.</p>
          <div className={s.three}>{(["thursday_evening", "sunday_morning", "sunday_evening"] as const).map(cult =>
            <Input key={cult} label={CULT_LABELS[cult]} type="time" required value={draft.calendar[cult]}
              onChange={event => edit(config => { config.calendar[cult] = event.target.value; })} />)}</div>
        </section>
      </>}

      {tab === "functions" && <section className={s.card}>
        <h2>Funções do sistema</h2>
        <p className={s.muted}>Estas atividades são executadas diretamente no sistema e não aparecem na lista de ministérios.</p>
        <div className={s.tabs} role="group" aria-label="Função do sistema">{FUNCTION_CODES.map(code =>
          <button type="button" key={code} aria-pressed={fn === code} onClick={() => setFn(code)}>{draft.functions[code].label}</button>)}</div>
        <div className={s.grid}>
          <Input label="Nome da função" required maxLength={160} value={currentFunction.label}
            onChange={event => edit(config => { config.functions[fn].label = event.target.value; })} />
          <Check label={fn === "service_order" ? "Permitir apoio de outras pessoas na Ordem do Culto" : "Função ativa"}
            checked={currentFunction.enabled} onChange={value => edit(config => { config.functions[fn].enabled = value; })} />
        </div>
        <label className={s.field}>Descrição<textarea maxLength={1000} value={currentFunction.description}
          onChange={event => edit(config => { config.functions[fn].description = event.target.value; })} /></label>
        {fn === "service_order" && <Alert appearance="workspace" tone="info" title="A Ordem do Culto permanece sob responsabilidade do pastor.">
          O pastor mantém o acesso completo. As pessoas indicadas abaixo ajudam a preparar o roteiro.
        </Alert>}
        <fieldset className={s.fieldset}><legend>Perfis com acesso</legend>
          <div className={s.three}>{Object.entries(ROLE_LABELS).map(([role, label]) =>
            <Check key={role} label={label}
              checked={(fn === "service_order" && role === "PASTOR") || currentFunction.roles.includes(role)}
              disabled={fn === "service_order" && role === "PASTOR"}
              onChange={checked => edit(config => { config.functions[fn].roles = toggleValue(config.functions[fn].roles, role, checked); })} />)}</div>
          <p className={s.muted}>Os perfis concedem acesso somente quando atribuídos à congregação. Para um líder específico, adicione a pessoa abaixo.</p>
        </fieldset>
        <PeoplePicker key={fn} label="Pessoas designadas" value={currentFunction.personIds} people={people}
          onChange={(ids, added) => { remember(added); edit(config => { config.functions[fn].personIds = ids; }); }} />

        {fn === "service_order" && <>
          <fieldset className={s.fieldset}><legend>Regras da Ordem do Culto</legend>
            <div className={s.grid}>
              <Check label="Pastor pode indicar pessoas para ajudá-lo" checked={draft.functions.service_order.pastorCanDelegate}
                onChange={value => edit(c => { c.functions.service_order.pastorCanDelegate = value; })} />
              <Check label="Pessoas de apoio podem aprovar roteiros" checked={draft.functions.service_order.delegatesCanApprove}
                onChange={value => edit(c => { c.functions.service_order.delegatesCanApprove = value; })} />
              <Check label="Pessoas de apoio podem publicar roteiros" checked={draft.functions.service_order.delegatesCanPublish}
                onChange={value => edit(c => { c.functions.service_order.delegatesCanPublish = value; })} />
              <Check label="Pessoas de apoio podem revisar publicações" checked={draft.functions.service_order.delegatesCanRevise}
                onChange={value => edit(c => { c.functions.service_order.delegatesCanRevise = value; })} />
              <Check label="Pessoas de apoio podem alterar o planejamento" checked={draft.functions.service_order.delegatesCanConfigure}
                onChange={value => edit(c => { c.functions.service_order.delegatesCanConfigure = value; })} />
              <Check label="Incluir prelúdio antes do início oficial" checked={draft.functions.service_order.preludeBeforeOfficial}
                onChange={value => edit(c => { c.functions.service_order.preludeBeforeOfficial = value; })} />
            </div>
            <div className={s.three}>
              {numberField("Máximo de atividades por culto", draft.functions.service_order.maxItems, 1, 100, value => edit(c => { c.functions.service_order.maxItems = value; }))}
              {numberField("Duração máxima de cada atividade (minutos)", draft.functions.service_order.maxItemMinutes, 1, 360, value => edit(c => { c.functions.service_order.maxItemMinutes = value; }))}
              {numberField("Tolerância para relacionar escalas ao culto (minutos)", draft.functions.service_order.floorWindowMinutes, 0, 360, value => edit(c => { c.functions.service_order.floorWindowMinutes = value; }))}
            </div>
          </fieldset>
        </>}
        {fn === "events" && <fieldset className={s.fieldset}><legend>Regras de eventos e logística</legend>
          <Select label="Tipo padrão de inscrição" value={draft.functions.events.defaultTicketPolicy}
            options={[{ value: "REGISTRATION", label: "Um ingresso por inscrição" }, { value: "PARTICIPANT", label: "Um QR por participante, enviado por e-mail" }]}
            onChange={event => edit(c => { c.functions.events.defaultTicketPolicy = event.target.value as "REGISTRATION" | "PARTICIPANT"; })} />
          <div className={s.grid}>
            <Check label="Exigir local para publicar o evento" checked={draft.functions.events.requireLocation}
              onChange={value => edit(c => { c.functions.events.requireLocation = value; })} />
            <Check label="Exigir descrição para publicar o evento" checked={draft.functions.events.requireDescription}
              onChange={value => edit(c => { c.functions.events.requireDescription = value; })} />
            <Check label="Exigir imagem para publicar o evento" checked={draft.functions.events.requireImage}
              onChange={value => edit(c => { c.functions.events.requireImage = value; })} />
          </div>
        </fieldset>}
        {fn === "connection" && <>
          <fieldset className={s.fieldset}><legend>Regras da equipe Conexão</legend>
            <div className={s.grid}>
              <Check label="Manter o acesso da equipe Conexão já cadastrada" checked={draft.functions.connection.preserveLegacyAccess}
                onChange={value => edit(c => { c.functions.connection.preserveLegacyAccess = value; })} />
              <Check label="Permitir que a própria pessoa se inscreva na trilha" checked={draft.functions.connection.allowSelfEnrollment}
                onChange={value => edit(c => { c.functions.connection.allowSelfEnrollment = value; })} />
              <Check label="Permitir inscrição automática de convidados" checked={draft.functions.connection.allowGuestSelfEnrollment}
                disabled={!draft.functions.connection.allowSelfEnrollment}
                onChange={value => edit(c => { c.functions.connection.allowGuestSelfEnrollment = value; })} />
              {numberField("Máximo de caracteres na anotação de progresso", draft.functions.connection.maxProgressNote, 1, 2000,
                value => edit(c => { c.functions.connection.maxProgressNote = value; }))}
            </div>
          </fieldset>
          <fieldset className={s.fieldset}><legend>Formas de recebimento que dispensam as etapas de batismo</legend>
            <div className={s.three}>{[["TRANSFERENCIA", "Transferência"], ["RECONCILIACAO", "Reconciliação"], ["ACLAMACAO", "Aclamação"]].map(([code, label]) =>
              <Check key={code} label={label} checked={draft.functions.connection.baptismWaiverModalities.includes(code)}
                onChange={checked => edit(c => { c.functions.connection.baptismWaiverModalities = toggleValue(c.functions.connection.baptismWaiverModalities, code, checked); })} />)}</div>
          </fieldset>
          <fieldset className={s.fieldset}><legend>Trilha da Conexão</legend>
            <Input label="Nome da trilha" required maxLength={160} value={draft.functions.connection.trackName}
              onChange={event => edit(c => { c.functions.connection.trackName = event.target.value; })} />
            <ol className={s.list}>{draft.functions.connection.stages.map((stage, index) => <li className={s.module} key={stage.code}>
              <Input label={`Etapa ${index + 1}`} required maxLength={160} value={stage.title}
                onChange={event => edit(c => { c.functions.connection.stages[index].title = event.target.value; })} />
              <label className={s.field}>Descrição da etapa {index + 1}<textarea maxLength={1000} value={stage.description}
                onChange={event => edit(c => { c.functions.connection.stages[index].description = event.target.value; })} /></label>
            </li>)}</ol>
          </fieldset>
        </>}
      </section>}
    </fieldset>

    <div className={s.savebar}>
      <span className={s.muted}>{dirty ? "Há alterações não salvas." : data.history[0]
        ? `Última alteração: ${formatOrganizationDate(data.history[0].createdAt)} (Brasília)` : "Nenhuma configuração salva."}</span>
      <div className={s.actions}>
        <button type="button" className={ui.workspaceSecondary} disabled={busy}
          onClick={() => { setNotice(""); void load(); }}>{dirty ? "Descartar e recarregar" : "Recarregar"}</button>
        <button type="button" className={ui.workspacePrimary} disabled={busy || (!dirty && Boolean(data.revision))} onClick={save}>
          {busy ? "Salvando…" : "Salvar configuração"}</button>
      </div>
    </div>
  </div>;
}
