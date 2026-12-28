"use client";

import { useEffect, useState, type FormEvent } from "react";
import { ApiRequestError, apiGet, apiGetPublic, apiPost, loadStoredToken } from "../../lib/api";
import { dasError } from "../../lib/das-operations";
import { safeChurchLifeSection } from "../../lib/auth-destination";
import { withBasePath } from "../../lib/paths";
import { PortalBroadcastProvider, PortalBroadcastSection } from "../PortalBroadcast";
import { PublishedFriendshipGroups } from "../PublishedFriendshipGroups";
import { ChurchSitePanel } from "./ChurchSitePanel";
import s from "./church-life.module.css";

type Config = {
  communication: boolean; content: boolean; live: boolean; contribution: boolean; cells: boolean;
  kids: boolean; pulse: boolean; tracks: boolean; support: boolean;
  welcomeTitle: string; welcomeBody: string; liveFallbackUrl: string; contributionKinds: string[];
  pulsePrompt: string; usageSteps: { title: string; body: string }[];
};
type Hub = {
  churchName: string; personName: string | null; config: Config;
  desks: { content: boolean; treasury: boolean; pastoral: boolean; kids: boolean; support: boolean; rules: boolean };
  posts: { id: string; kind: string; title: string; body: string; mediaUrl: string | null }[];
  contributions: { id: string; kind: string; amountCents: number; status: string }[];
  pulse: { id: string; mood: string; note: string | null; shareWithPastoral: boolean }[];
  kids: {
    children: { id: string; displayName: string }[];
    rooms: { id: string; name: string; ageLabel: string; capacity: number }[];
    open: { id: string; pickupCode: string; roomName: string; childName: string }[];
  };
  support: { id: string; topic: string; body: string; status: string; reply: string | null }[];
  receivingAccounts: { id: string; displayName: string; pixKey: string }[];
};
type Group = { id: string; name: string; meetsAtHint: string | null; leaderName: string | null; status: string | null };
type Journey = { journey: { name: string; stages: { id: string; title: string; completed: boolean }[] } | null; canSelfEnroll?: boolean };
type Live = { broadcast: { id: string; title: string; embeddable: boolean } | null };

const SECTIONS = [
  ["inicio", "Início"], ["igreja", "Igreja"], ["agenda", "Agenda"], ["videos", "Vídeos"],
  ["avisos", "Avisos"], ["live", "Live"], ["celulas", "Células"],
  ["kids", "Kids"], ["sentimento", "Sentimento"], ["trilha", "Trilha"], ["contribuir", "Contribuir"], ["ajuda", "Ajuda"],
] as const;

const MOODS = [
  ["bem", "Estou bem"], ["grato", "Grato"], ["cansado", "Cansado"], ["triste", "Triste"], ["precisa_conversar", "Preciso conversar"],
] as const;

function money(cents: number) {
  return (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function lifeError(error: unknown) {
  if (error instanceof ApiRequestError && error.message) {
    try {
      const parsed = JSON.parse(error.message) as { message?: string | string[] };
      const text = Array.isArray(parsed.message) ? parsed.message[0] : parsed.message;
      if (text) return text;
    } catch {
      if (error.message.length < 180 && !error.message.includes("falhou")) return error.message;
    }
  }
  return dasError(error);
}

export function ChurchLifeHub() {
  const [hub, setHub] = useState<Hub>();
  const [groups, setGroups] = useState<Group[]>([]);
  const [journey, setJourney] = useState<Journey>();
  const [live, setLive] = useState<Live | null>(null);
  const [section, setSection] = useState<(typeof SECTIONS)[number][0]>("inicio");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [mood, setMood] = useState("bem");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const sectionFromUrl = safeChurchLifeSection(new URLSearchParams(window.location.search).get("secao"));
    if (sectionFromUrl) setSection(sectionFromUrl);
  }, []);

  function openSection(next: (typeof SECTIONS)[number][0]) {
    setSection(next);
    setMessage("");
    setError("");
    const url = new URL(window.location.href);
    url.searchParams.set("secao", next);
    window.history.replaceState(null, "", url);
  }

  async function load() {
    const token = loadStoredToken();
    if (!token) { setError("Entre para abrir a vida da igreja."); return; }
    try {
      const data = await apiGet<Hub>("/church-life/me", token);
      setHub(data);
      setError("");
      const tasks: Promise<void>[] = [];
      if (data.config.cells) {
        tasks.push(apiGet<{ groups: Group[] }>("/group-requests/catalog", token).then(result => setGroups(result.groups)).catch(() => setGroups([])));
      }
      if (data.config.tracks) {
        tasks.push(apiGet<Journey>("/discipleship/me/connection", token).then(setJourney).catch(() => setJourney({ journey: null })));
      }
      if (data.config.live) {
        tasks.push(apiGetPublic<Live>("/public/youtube-live").then(setLive).catch(() => setLive(null)));
      }
      await Promise.all(tasks);
    } catch (issue) {
      setError(lifeError(issue));
    }
  }

  useEffect(() => { void load(); }, []);

  async function send(path: string, body: unknown, ok: string, form?: HTMLFormElement) {
    const token = loadStoredToken();
    if (!token || busy) return;
    setMessage("");
    setBusy(true);
    try {
      await apiPost(path, token, body);
      form?.reset();
      setMessage(ok);
      setError("");
      await load();
    } catch (issue) {
      setError(lifeError(issue));
    } finally {
      setBusy(false);
    }
  }

  if (!hub && !error) return <p className={s.notice}>Abrindo a vida da igreja…</p>;
  if (!hub) return <p className={s.error}>{error}</p>;
  const config = hub.config;
  const notices = hub.posts.filter(post => post.kind === "NOTICE");
  const contents = hub.posts.filter(post => post.kind === "CONTENT");
  const guides = hub.posts.filter(post => post.kind === "GUIDE");

  return <div className={s.page}>
    <section className={s.hero}>
      <p className={s.kicker}>{hub.churchName}</p>
      <h1>{config.welcomeTitle}</h1>
      <p>{hub.personName ? `${hub.personName}, ` : ""}{config.welcomeBody}</p>
      <div className={s.chips} role="tablist" aria-label="Frentes da vida da igreja">
        {SECTIONS.filter(([key]) => key === "inicio" || key === "igreja" || key === "agenda" || key === "videos" || (key === "avisos" && (config.communication || config.content)) || (key === "live" && config.live) || (key === "celulas" && config.cells) || (key === "kids" && config.kids) || (key === "sentimento" && config.pulse) || (key === "trilha" && config.tracks) || (key === "contribuir" && config.contribution) || (key === "ajuda" && config.support)).map(([key, label]) =>
          <button key={key} type="button" role="tab" aria-selected={section === key} className={section === key ? s.chipOn : s.chip} onClick={() => openSection(key)}>{label}</button>)}
      </div>
    </section>
    {error && <p className={`${s.error} ${s.banner}`} role="alert">{error}</p>}
    {message && <p className={`${s.ok} ${s.banner}`} role="status">{message}</p>}
    {(hub.desks.rules || hub.desks.content || hub.desks.treasury || hub.desks.kids || hub.desks.support || hub.desks.pastoral) &&
      <p><a className={s.ghost} href={withBasePath("/app/vida/gestao/")}>Abrir gestão da vida da igreja</a></p>}

    {section === "inicio" && <div className={s.stack}>
      <section className={s.card}>
        <h2>Hoje na igreja</h2>
        <p className={s.muted}>{config.live && live?.broadcast ? "A transmissão está no ar." : "Quando o culto começar, a live aparece aqui."}</p>
        <ul className={s.list}>
          {notices.slice(0, 3).map(post => <li key={post.id} className={s.item}><strong>{post.title}</strong><span>{post.body}</span></li>)}
          {notices.length === 0 && <li className={s.item}>Nenhum aviso publicado agora.</li>}
        </ul>
      </section>
      <div className={s.shortcuts}>
        <button type="button" className={s.shortcut} onClick={() => openSection("igreja")}><strong>Igreja</strong><span>Quem somos, fotos e redes</span></button>
        <button type="button" className={s.shortcut} onClick={() => openSection("agenda")}><strong>Agenda</strong><span>Os encontros publicados</span></button>
        {config.cells && <button type="button" className={s.shortcut} onClick={() => openSection("celulas")}><strong>Células</strong><span>Pedir participação no grupo</span></button>}
        {config.contribution && <button type="button" className={s.shortcut} onClick={() => openSection("contribuir")}><strong>Contribuir</strong><span>Copiar o PIX e informar</span></button>}
        {config.kids && <button type="button" className={s.shortcut} onClick={() => openSection("kids")}><strong>Kids</strong><span>Check-in do responsável</span></button>}
        {config.support && <button type="button" className={s.shortcut} onClick={() => openSection("ajuda")}><strong>Ajuda</strong><span>Como usar e pedir suporte</span></button>}
      </div>
    </div>}

    {(section === "igreja" || section === "agenda" || section === "videos") && <ChurchSitePanel pane={section} />}

    {section === "avisos" && <div className={s.grid}>
      <section className={s.card}>
        <h2>Comunicação</h2>
        <ul className={s.list}>{notices.map(post => <li key={post.id} className={s.item}><strong>{post.title}</strong><p>{post.body}</p></li>)}</ul>
        {notices.length === 0 && <p className={s.muted}>A equipe ainda não publicou um aviso.</p>}
      </section>
      <section className={s.card}>
        <h2>Conteúdo</h2>
        <ul className={s.list}>{contents.map(post => <li key={post.id} className={s.item}><strong>{post.title}</strong><p>{post.body}</p>{post.mediaUrl && <a href={post.mediaUrl}>Abrir conteúdo</a>}</li>)}</ul>
        {contents.length === 0 && <p className={s.muted}>Os conteúdos publicados aparecem aqui.</p>}
      </section>
    </div>}

    {section === "live" && <section className={s.card}>
      <p className={s.liveBadge}>{live?.broadcast ? <><span className={s.dot} /> Ao vivo</> : "Canal da igreja"}</p>
      <h2>{live?.broadcast?.title ?? "Culto e transmissões"}</h2>
      <div className={s.live}>
        {live?.broadcast?.embeddable
          ? <iframe title={live.broadcast.title} src={`https://www.youtube.com/embed/${live.broadcast.id}`} allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowFullScreen />
          : <p>A transmissão abre no canal quando estiver no ar.</p>}
      </div>
      <p className={s.actions}><a className={s.primary} href={live?.broadcast ? `https://www.youtube.com/watch?v=${live.broadcast.id}` : config.liveFallbackUrl}>Assistir no canal</a></p>
      <PortalBroadcastProvider><PortalBroadcastSection /></PortalBroadcastProvider>
    </section>}

    {section === "celulas" && <div className={s.stack}>
    <section className={s.card}>
      <h2>Células e grupos</h2>
      <p className={s.muted}>O endereço completo aparece depois que você participa. O pedido segue a regra já usada pela Conexão.</p>
      <ul className={s.list}>{groups.map(group => <li key={group.id} className={s.item}>
        <strong>{group.name}</strong>
        <span>{group.meetsAtHint ?? "Horário a confirmar"}{group.leaderName ? ` · Líder ${group.leaderName}` : ""}</span>
        <div className={s.actions}>
          {group.status === "MEMBER" ? <span className={s.status}>Você participa</span> : group.status === "PENDING" ? <span className={s.status}>Pedido em análise</span> : group.leaderName ? <button type="button" className={s.primary} disabled={busy} onClick={() => void send(`/group-requests/groups/${group.id}`, {}, "Pedido enviado.")}>Pedir participação</button> : <span>Este grupo ainda não recebe pedidos.</span>}
        </div>
      </li>)}</ul>
      {groups.length === 0 && <p className={s.muted}>Nenhum grupo aberto para pedido agora.</p>}
    </section>
    <PublishedFriendshipGroups />
    </div>}

    {section === "kids" && <div className={s.grid}>
      <section className={s.card}>
        <h2>Check-in Kids</h2>
        <p className={s.muted}>O código de retirada fica com o responsável. A sala só libera a criança com esse código.</p>
        <form className={s.form} onSubmit={(event: FormEvent<HTMLFormElement>) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          void send("/church-life/kids/check-in", { childPersonId: data.get("childPersonId"), roomId: data.get("roomId") }, "Check-in feito. Guarde o código.", event.currentTarget);
        }}>
          <label>Criança<select name="childPersonId" required>{hub.kids.children.map(child => <option key={child.id} value={child.id}>{child.displayName}</option>)}</select></label>
          <label>Sala<select name="roomId" required>{hub.kids.rooms.map(room => <option key={room.id} value={room.id}>{room.name} · {room.ageLabel}</option>)}</select></label>
          <button className={s.primary} type="submit" disabled={busy || hub.kids.children.length === 0 || hub.kids.rooms.length === 0}>Fazer check-in</button>
        </form>
        {hub.kids.children.length === 0 && <p className={s.muted}>Quando houver uma criança sob sua responsabilidade, ela aparece aqui.</p>}
      </section>
      <section className={s.card}>
        <h2>Na sala agora</h2>
        <ul className={s.list}>{hub.kids.open.map(item => <li key={item.id} className={s.item}>
          <strong>{item.childName}</strong>
          <span>{item.roomName}</span>
          <div className={s.code}>{item.pickupCode}</div>
          <form className={s.form} onSubmit={(event: FormEvent<HTMLFormElement>) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            void send(`/church-life/kids/check-in/${item.id}/check-out`, { pickupCode: data.get("pickupCode") }, "Retirada registrada.", event.currentTarget);
          }}>
            <label>Código de retirada<input name="pickupCode" inputMode="numeric" maxLength={6} required /></label>
            <button className={s.ghost} type="submit" disabled={busy}>Registrar retirada</button>
          </form>
        </li>)}</ul>
        {hub.kids.open.length === 0 && <p className={s.muted}>Nenhuma criança em sala neste momento.</p>}
      </section>
    </div>}

    {section === "sentimento" && <section className={s.card}>
      <h2>{config.pulsePrompt}</h2>
      <p className={s.muted}>Só a pastoral vê o que você autorizar. O restante fica com você.</p>
      <form className={s.form} onSubmit={(event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        void send("/church-life/pulse", { mood, note: data.get("note"), shareWithPastoral: data.get("share") === "on" }, "Registrado. Obrigado por contar.", event.currentTarget);
      }}>
        <div className={s.moods}>{MOODS.map(([value, label]) => <button key={value} type="button" className={mood === value ? s.moodOn : s.mood} onClick={() => setMood(value)}>{label}</button>)}</div>
        <label>Se quiser, escreva<textarea name="note" rows={3} maxLength={400} /></label>
        <label><input name="share" type="checkbox" /> Quero que a pastoral veja este registro</label>
        <button className={s.primary} type="submit" disabled={busy}>Guardar</button>
      </form>
      <ul className={s.list}>{hub.pulse.map(item => <li key={item.id} className={s.item}><strong>{MOODS.find(moodItem => moodItem[0] === item.mood)?.[1] ?? item.mood}</strong>{item.note && <span>{item.note}</span>}<span className={s.status}>{item.shareWithPastoral ? "Compartilhado com a pastoral" : "Só você vê este registro"}</span></li>)}</ul>
    </section>}

    {section === "trilha" && <section className={s.card}>
      <h2>{journey?.journey?.name ?? "Trilha de conexão"}</h2>
      {journey?.journey
        ? <ol className={s.steps}>{journey.journey.stages.map(stage => <li key={stage.id}><div><strong>{stage.title}</strong><p className={s.muted}>{stage.completed ? "Concluída" : "Em andamento"}</p></div></li>)}</ol>
        : <p className={s.muted}>Você ainda não está na trilha.</p>}
      {!journey?.journey && journey?.canSelfEnroll && <button type="button" className={s.primary} disabled={busy} onClick={() => void send("/discipleship/me/connection", {}, "Inscrição na trilha confirmada.")}>Começar a trilha</button>}
      <p><a href={withBasePath("/app/conexao/")}>Abrir a mesa da Conexão</a></p>
    </section>}

    {section === "contribuir" && <div className={s.grid}>
      <section className={s.card}>
        <h2>Contribuir</h2>
        <p className={s.muted}>A transferência é feita por você. O sistema só registra o aviso e espera a confirmação da tesouraria. Nada é marcado como pago sozinho.</p>
        {hub.receivingAccounts.map(account => <div key={account.id} className={s.pix}>
          <div><strong>{account.displayName}</strong><div><code>{account.pixKey}</code></div></div>
          <button type="button" className={s.chipOn} onClick={() => void navigator.clipboard.writeText(account.pixKey).then(() => setMessage("Chave PIX copiada."))}>Copiar PIX</button>
        </div>)}
        {hub.receivingAccounts.length === 0 && <p className={s.muted}>A tesouraria ainda não publicou uma chave PIX.</p>}
        <form className={s.form} onSubmit={(event: FormEvent<HTMLFormElement>) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          const reais = Number(String(data.get("amount") ?? "").replace(",", "."));
          if (!Number.isFinite(reais) || reais <= 0) { setError("Informe um valor maior que zero."); return; }
          void send("/church-life/contributions", {
            kind: data.get("kind"),
            amountCents: Math.round(reais * 100),
            receivingAccountId: data.get("account") || undefined,
            note: data.get("note"),
          }, "Contribuição informada. A tesouraria confirma o recebimento.", event.currentTarget);
        }}>
          <label>Tipo<select name="kind">{config.contributionKinds.map(kind => <option key={kind}>{kind}</option>)}</select></label>
          <label>Valor<input name="amount" inputMode="decimal" required placeholder="0,00" /></label>
          <label>Conta<select name="account">{hub.receivingAccounts.map(account => <option key={account.id} value={account.id}>{account.displayName}</option>)}</select></label>
          <label>Observação<input name="note" maxLength={240} /></label>
          <button className={s.primary} type="submit" disabled={busy}>Informar contribuição</button>
        </form>
      </section>
      <section className={s.card}>
        <h2>Seus registros</h2>
        <ul className={s.list}>{hub.contributions.map(item => <li key={item.id} className={s.item}><strong>{item.kind} · {money(item.amountCents)}</strong><span className={s.status}>{item.status === "CONFIRMED" ? "Recebimento confirmado" : "Aguardando a tesouraria"}</span></li>)}</ul>
        {hub.contributions.length === 0 && <p className={s.muted}>Você ainda não informou uma contribuição.</p>}
      </section>
    </div>}

    {section === "ajuda" && <div className={s.grid}>
      <section className={s.card}>
        <h2>Suporte e implantação</h2>
        <form className={s.form} onSubmit={(event: FormEvent<HTMLFormElement>) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          void send("/church-life/support", { topic: data.get("topic"), body: data.get("body") }, "Pedido enviado.", event.currentTarget);
        }}>
          <label>Assunto<select name="topic">
            <option value="implantacao">Implantação</option>
            <option value="uso">Como usar</option>
            <option value="acesso">Acesso</option>
            <option value="celula">Célula</option>
            <option value="kids">Kids</option>
            <option value="contribuicao">Contribuição</option>
            <option value="outro">Outro</option>
          </select></label>
          <label>Pedido<textarea name="body" rows={4} required maxLength={1200} /></label>
          <button className={s.primary} type="submit" disabled={busy}>Enviar pedido</button>
        </form>
        <ul className={s.list}>{hub.support.map(item => <li key={item.id} className={s.item}><strong>{item.body}</strong><span>{item.reply ?? "A equipe ainda vai responder."}</span></li>)}</ul>
      </section>
      <section className={s.card}>
        <h2>Guia</h2>
        <ol className={s.steps}>{config.usageSteps.map(step => <li key={step.title}><div><strong>{step.title}</strong><p className={s.muted}>{step.body}</p></div></li>)}</ol>
        <ul className={s.list}>{guides.map(post => <li key={post.id} className={s.item}><strong>{post.title}</strong><p>{post.body}</p></li>)}</ul>
      </section>
    </div>}
  </div>;
}
