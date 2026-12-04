"use client";

import { sortByName } from "@idbrf/shared";
import { useEffect, useState } from "react";
import { AppShell, usePersonaAccess, UIIcon } from "../AppShell";
import { apiGet, apiPost, clearToken, loadStoredToken } from "../../lib/api";
import { dasError } from "../../lib/das-operations";
import { SecretaryDossier } from "../SecretaryDossier";
import { PageHeader } from "../ui/PageHeader";
import { Modal } from "../ui/Modal";
import ui from "../ui/ui.module.css";
import s from "./birthdays-desk.module.css";
import { BIRTHDAY_AUDIENCE, birthdayFixture, birthdayMessage, birthdayWhatsAppPhone, birthdayWhatsAppUrl, filterBirthdays, isBirthdayFixture, type BirthdayContactFilter, type BirthdayRow } from "./birthday-roster";

const periods = {
  today: { label: "Hoje", icon: "birthday" },
  week: { label: "Próximos 7 dias", icon: "calendar" },
  month: { label: "Este mês", icon: "month" },
} as const;
type Period = keyof typeof periods;
type Birthday = BirthdayRow;

const dossierHistoryKey = "idbrfBirthdayDossier";

function BirthdayList({ pastoral }: { pastoral: boolean }) {
  const access = usePersonaAccess();
  const permitted = access.kind === "ready" && access.roles.some(role => ["SECRETARIA", "PASTOR", "PLATFORM_ADMIN"].includes(role));
  const [period, setPeriod] = useState<Period>("today");
  const [birthdays, setBirthdays] = useState<Birthday[]>();
  const [fault, setFault] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [source, setSource] = useState<"registry" | "fixture">("registry");
  const [query, setQuery] = useState("");
  const [contact, setContact] = useState<BirthdayContactFilter>("all");
  const [greeting, setGreeting] = useState<{ personId: string; name: string; text: string; example: boolean; phone: string | null; contactKind: Birthday["contactKind"]; channel: "app" | "whatsapp" } | null>(null);
  const [confirmRecipient, setConfirmRecipient] = useState(false);
  const [appNote, setAppNote] = useState("");
  const [appFault, setAppFault] = useState("");
  const [sending, setSending] = useState(false);
  const [dossierId, setDossierId] = useState<string | null>(null);
  useEffect(() => {
    const update = () => {
      const id: unknown = window.history.state?.[dossierHistoryKey];
      setDossierId(typeof id === "string" ? id : null);
    };
    update();
    window.addEventListener("popstate", update);
    return () => window.removeEventListener("popstate", update);
  }, []);
  useEffect(() => {
    if (!permitted) return;
    const token = loadStoredToken();
    if (!token) return;
    let active = true;
    setBirthdays(undefined);
    setFault("");
    void apiGet<{ birthdays: Birthday[] }>("/reports/birthdays?period=" + period, token)
      .then(result => { if (active) setBirthdays(sortByName(result.birthdays, person => person.name)); })
      .catch(error => { if (active) setFault(dasError(error)); });
    return () => { active = false; };
  }, [period, permitted, attempt]);
  if (access.kind === "preview" && pastoral) return <PageHeader appearance="workspace" heading="h1" title="Aniversariantes" />;
  if (!permitted) return null;

  const token = loadStoredToken();
  const rows = source === "fixture" ? birthdayFixture : birthdays;
  const shown = rows ? filterBirthdays(rows, query, contact) : [];
  function closeDossier() {
    setDossierId(null);
    if (window.history.state?.[dossierHistoryKey]) window.history.back();
  }

  return <div className={s.page}>
    {dossierId && token && <SecretaryDossier key={dossierId} token={token}
      personId={dossierId} households={[]} canEdit={false} canReadDocuments
      credential={{ known: false }} onClose={closeDossier} onSessionExpired={() => {
        clearToken();
        window.location.reload();
      }} />}
    <PageHeader appearance="workspace" heading="h1" title="Aniversariantes"
      description="Consulte os aniversariantes, prepare uma felicitação pelo WhatsApp ou um aviso no aplicativo." />
    <Modal open={Boolean(greeting)} appearance="workspace" title={greeting ? "Mensagem para " + greeting.name : "Mensagem de aniversário"} onClose={() => setGreeting(null)}>
      {greeting && <div className={s.birthdayGreeting} data-birthday-preview="local" data-app-notice={greeting.channel === "app" ? "official" : undefined}>
        <label>Mensagem de aniversário<textarea value={greeting.text} rows={5} maxLength={1200}
          onChange={event => setGreeting({ ...greeting, text: event.target.value })} /></label>
        {greeting.channel === "app" ? <>
        <p>{BIRTHDAY_AUDIENCE}</p>
        <p>Destinatário: {greeting.name}. {greeting.example ? "Registro demonstrativo. Nenhum dado real entra neste fluxo." : "A mensagem fica no aplicativo da congregação."}</p>
        <label><input type="checkbox" checked={confirmRecipient} onChange={event => setConfirmRecipient(event.target.checked)} /> Confirmo o destinatário {greeting.name}</label>
        <p>Nenhum serviço externo é aberto. A tela bloqueada mostra só que existe um aviso.</p>
        {appFault && <p role="alert">{appFault}</p>}
        {appNote && <p role="status">{appNote}</p>}
        {greeting.text.trim() && <button type="button" className={ui.workspacePrimary} disabled={!confirmRecipient || sending} onClick={() => {
          if (!token) return;
          setSending(true);
          setAppFault("");
          void apiPost<{ notice: string }>("/reports/birthday-app-notice", token, {
            personId: greeting.personId, message: greeting.text.trim(), recipientName: greeting.name,
          }).then(result => setAppNote(result.notice))
            .catch(error => setAppFault(dasError(error)))
            .finally(() => setSending(false));
        }}><UIIcon name="bell" size={19} />Registrar no aplicativo</button>}
        </> : <>
          <p>Destinatário: {greeting.name} {greeting.contactKind === "GUARDIAN" ? "· contato do responsável" : ""}.</p>
          {greeting.example ? <p>Registro demonstrativo. Nenhuma conversa externa é aberta para dados de exemplo.</p> : <p>{birthdayWhatsAppPhone(greeting.phone) ? "Telefone cadastrado: " + greeting.phone : "Não há telefone válido no cadastro. Confira o contato antes de enviar."}</p>}
          <p>Revise a mensagem e o destinatário. Abrir o WhatsApp não envia nem registra a mensagem automaticamente.</p>
          {!greeting.example && birthdayWhatsAppUrl(greeting.phone, greeting.text) && <>
            <label className={s.confirmLine}><input type="checkbox" checked={confirmRecipient} onChange={event => setConfirmRecipient(event.target.checked)} /> Confirmo o destinatário e o telefone cadastrado</label>
            <button type="button" className={s.whatsappAction} disabled={!confirmRecipient} onClick={() => {
              const url = birthdayWhatsAppUrl(greeting.phone, greeting.text);
              if (url && confirmRecipient) window.open(url, "_blank", "noopener,noreferrer");
            }}><UIIcon name="whatsapp" size={20} /> Abrir WhatsApp</button>
          </>}
          <button type="button" className={ui.workspaceQuiet} disabled={!greeting.text.trim()} onClick={() => {
            void navigator.clipboard.writeText(greeting.text.trim()).then(() => setAppNote("Mensagem copiada. Nenhum envio foi feito.")).catch(() => setAppFault("Não foi possível copiar. Selecione o texto da mensagem."));
          }}>Copiar mensagem</button>
          {appNote && <p role="status">{appNote}</p>}{appFault && <p role="alert">{appFault}</p>}
        </>}
      </div>}
    </Modal>
    <section className={s.directory} aria-label="Agenda de aniversários">
      <div className={s.directoryBar}>
        <h2 className={s.directoryTitle}><span className={s.directoryMark}><UIIcon name="birthday" size={22} /></span> Agenda de aniversários</h2>
        <div className={ui.workspaceChoices} role="group" aria-label="Período dos aniversários">
          {(Object.keys(periods) as Period[]).map(key => <button type="button" key={key} aria-pressed={period === key}
            onClick={() => {
              if (period === key) return;
              setBirthdays(undefined);
              setPeriod(key);
            }}><UIIcon name={periods[key].icon} size={16} />{periods[key].label}</button>)}
        </div>
        {shown.length > 0 && <span className={s.resultCount} role="status">
          {shown.length} {shown.length === 1 ? "aniversariante" : "aniversariantes"}
        </span>}
      </div>
      <div className={s.directoryBar}>
        <label>Buscar por nome<input value={query} maxLength={80} onChange={event => setQuery(event.target.value)} /></label>
        <label>Contato<select value={contact} onChange={event => setContact(event.target.value as BirthdayContactFilter)}>
          <option value="all">Todos</option>
          <option value="ready">Com telefone para WhatsApp</option>
          <option value="missing">Sem telefone válido</option>
          <option value="blocked">Aviso pausado</option>
        </select></label>
        <div className={s.sourceControl} role="group" aria-label="Origem dos aniversários">
          <button type="button" aria-pressed={source === "registry"} onClick={() => setSource("registry")}>Cadastro</button>
          <button type="button" aria-pressed={source === "fixture"} onClick={() => setSource("fixture")}>Dados de exemplo</button>
        </div>
      </div>
      {source === "fixture" && <p className={s.notice} role="status">Modo demonstrativo. Estes registros são fictícios; nenhuma mensagem é enviada.</p>}
    {fault && source === "registry" ? <p className={s.notice} role="alert">{fault} <button type="button" className={ui.workspaceQuiet} onClick={() => setAttempt(attempt + 1)}>Tentar novamente</button></p> :
      source === "registry" && birthdays === undefined ? <p className={s.notice} role="status">Carregando aniversariantes…</p> :
      shown.length === 0 ? <div className={s.empty}><UIIcon name="calendar" size={24} /><p>Nenhum aniversário registrado nesse período.</p></div> :
      <ul className={s.people}>{shown.map(person => {
        const names = person.name.split("(", 1)[0].trim().split(/\s+/);
        const firstName = names[0];
        const initials = [firstName, ...(names.length > 1 ? [names.at(-1)] : [])]
          .map(name => name?.[0] ?? "").join("").toLocaleUpperCase("pt-BR");
        const example = isBirthdayFixture(person.id);
        const message = birthdayMessage(person);
        return <li key={person.id} className={s.person}>
          <div className={s.personIdentity} data-today={person.daysAway===0}>
            <span className={s.avatar} aria-hidden="true">{initials}</span>
            <div><strong>{person.name}</strong><time dateTime={person.date}>
              <UIIcon name="calendar" size={14} />{person.daysAway === 0 ? "Hoje · " : ""}{person.date.slice(8, 10)}/{person.date.slice(5, 7)}
            </time></div>
          </div>
          <div className={s.personActions}>
          {!example && <button type="button" className={ui.workspaceQuiet} onClick={event => {
            event.currentTarget.focus({ preventScroll: true });
            window.history.pushState({ ...window.history.state, [dossierHistoryKey]: person.id }, "");
            setDossierId(person.id);
          }}><UIIcon name="badge" size={17} />Abrir ficha<span className={s.srOnly}> de {person.name}</span></button>}
          {!person.contactBlocked && <button type="button" className={s.whatsappAction} onClick={() => {
            setAppNote(""); setAppFault(""); setConfirmRecipient(false);
            setGreeting({ personId: person.id, name: person.name, text: message, example, phone: person.phone, contactKind: person.contactKind, channel: "whatsapp" });
          }}><UIIcon name="whatsapp" size={19} />{example ? "Testar WhatsApp" : "Abrir WhatsApp"}</button>}
          {!person.contactBlocked
            ? <button type="button" className={s.appNotice} onClick={() => {
              setAppNote(""); setAppFault(""); setConfirmRecipient(false);
              setGreeting({ personId: person.id, name: person.name, text: message, example, phone: person.phone, contactKind: person.contactKind, channel: "app" });
            }}>
              <UIIcon name="bell" size={20} /> {example ? "Preparar aviso de exemplo" : "Avisar no aplicativo"}
            </button>
            : <span className={s.contactNote}>Aviso pausado no cadastro</span>}
          </div>
        </li>;
      })}</ul>}
    </section>
  </div>;
}

export function BirthdaysDesk({ pastoral = false }: { pastoral?: boolean }) {
  return <AppShell active={pastoral ? "pastoral" : "secretaria"} meta="Aniversariantes"
    pastoralSection={pastoral ? "aniversariantes" : undefined} secretarySection={pastoral ? undefined : "aniversariantes"}>
    <BirthdayList pastoral={pastoral} />
  </AppShell>;
}
