"use client";

import { useEffect, useState, type FormEvent } from "react";
import { ApiRequestError, apiGet, apiPost, apiPut, loadStoredToken } from "../../lib/api";
import { dasError } from "../../lib/das-operations";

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
import s from "./church-life.module.css";

type Config = {
  communication: boolean; content: boolean; live: boolean; contribution: boolean; cells: boolean;
  kids: boolean; pulse: boolean; tracks: boolean; support: boolean; kidsRequireGuardian: boolean;
  welcomeTitle: string; welcomeBody: string; liveFallbackUrl: string; contributionKinds: string[];
  pulsePrompt: string; usageSteps: { title: string; body: string }[];
};
type Desk = {
  config: Config; revision: string | null;
  posts: { id: string; kind: string; title: string; published: boolean }[];
  contributions: { id: string; kind: string; amountCents: number; status: string; personName: string }[];
  pulse: { id: string; mood: string; note: string | null; personName: string }[];
  rooms: { id: string; name: string; ageLabel: string; capacity: number }[];
  openKids: { id: string; childName: string; roomName: string; pickupCode: string }[];
  support: { id: string; topic: string; body: string; status: string; personName: string; reply: string | null }[];
};

const FLAGS: { key: keyof Config; label: string }[] = [
  { key: "communication", label: "Comunicação" },
  { key: "content", label: "Conteúdo" },
  { key: "live", label: "Live" },
  { key: "contribution", label: "Contribuição e doações" },
  { key: "cells", label: "Células" },
  { key: "kids", label: "Kids" },
  { key: "pulse", label: "Sentimento do membro" },
  { key: "tracks", label: "Trilhas" },
  { key: "support", label: "Suporte e método de uso" },
  { key: "kidsRequireGuardian", label: "Kids exige responsável legal" },
];

export function ChurchLifeDesk() {
  const [desk, setDesk] = useState<Desk>();
  const [config, setConfig] = useState<Config>();
  const [canEditRules, setCanEditRules] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function load() {
    const token = loadStoredToken();
    if (!token) { setError("Entre para abrir a gestão."); return; }
    try {
      const data = await apiGet<Desk>("/church-life/desk", token);
      setDesk(data);
      setConfig(data.config);
      setError("");
      try {
        await apiGet("/church-life/config", token);
        setCanEditRules(true);
      } catch {
        setCanEditRules(false);
      }
    } catch (issue) {
      setError(lifeError(issue));
    }
  }

  useEffect(() => { void load(); }, []);

  async function send(path: string, body: unknown, ok: string) {
    const token = loadStoredToken();
    if (!token) return;
    try {
      await apiPost(path, token, body);
      setMessage(ok);
      setError("");
      await load();
    } catch (issue) {
      setError(lifeError(issue));
    }
  }

  if (!desk || !config) return <p className={error ? s.error : s.notice}>{error || "Abrindo a gestão…"}</p>;

  return <div className={s.page}>
    <section className={s.hero}>
      <p className={s.kicker}>Igreja de Deus no Riacho Fundo I</p>
      <h1>Gestão da vida da igreja</h1>
      <p>As regras publicadas aqui passam a valer no aplicativo. Contribuição informada só vira recebida depois da tesouraria.</p>
    </section>
    {error && <p className={s.error}>{error}</p>}
    {message && <p className={s.ok}>{message}</p>}

    {canEditRules && <section className={s.card}>
      <h2>Regras do aplicativo</h2>
      {FLAGS.map(flag => <label key={flag.key} className={s.toggle}>
        <span>{flag.label}</span>
        <input type="checkbox" checked={Boolean(config[flag.key])} onChange={event => setConfig({ ...config, [flag.key]: event.target.checked })} />
      </label>)}
      <form className={s.form} onSubmit={event => {
        event.preventDefault();
        const token = loadStoredToken();
        if (!token) return;
        void apiPut("/church-life/config", token, { config, expectedRevision: desk.revision })
          .then(() => { setMessage("Regras publicadas."); return load(); })
          .catch(issue => setError(lifeError(issue)));
      }}>
        <label>Título<input value={config.welcomeTitle} onChange={event => setConfig({ ...config, welcomeTitle: event.target.value })} /></label>
        <label>Boas-vindas<textarea rows={3} value={config.welcomeBody} onChange={event => setConfig({ ...config, welcomeBody: event.target.value })} /></label>
        <label>Pergunta do sentimento<input value={config.pulsePrompt} onChange={event => setConfig({ ...config, pulsePrompt: event.target.value })} /></label>
        <label>Endereço da live<input value={config.liveFallbackUrl} onChange={event => setConfig({ ...config, liveFallbackUrl: event.target.value })} /></label>
        <label>Tipos de contribuição<input value={config.contributionKinds.join(", ")} onChange={event => setConfig({ ...config, contributionKinds: event.target.value.split(",").map(item => item.trim()).filter(Boolean) })} /></label>
        <button className={s.primary} type="submit">Publicar regras</button>
      </form>
    </section>}

    <div className={s.deskGrid}>
      <section className={s.card}>
        <h2>Publicar comunicação</h2>
        <form className={s.form} onSubmit={(event: FormEvent<HTMLFormElement>) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          void send("/church-life/posts", { kind: data.get("kind"), title: data.get("title"), body: data.get("body"), mediaUrl: data.get("mediaUrl"), published: true }, "Publicado no site e no aplicativo.");
          event.currentTarget.reset();
        }}>
          <label>Tipo<select name="kind"><option value="NOTICE">Aviso</option><option value="CONTENT">Conteúdo</option><option value="GUIDE">Guia</option></select></label>
          <label>Título<input name="title" required maxLength={120} /></label>
          <label>Texto<textarea name="body" required rows={4} maxLength={4000} /></label>
          <label>Link HTTPS<input name="mediaUrl" placeholder="https://" /></label>
          <button className={s.primary} type="submit">Publicar</button>
        </form>
        <ul className={s.list}>{desk.posts.map(post => <li key={post.id} className={s.item}><strong>{post.title}</strong><span>{post.kind === "NOTICE" ? "Aviso" : post.kind === "CONTENT" ? "Conteúdo" : "Guia"} · {post.published ? "No site e no aplicativo" : "Rascunho"}</span></li>)}</ul>
      </section>

      <section className={s.card}>
        <h2>Contribuições informadas</h2>
        <ul className={s.list}>{desk.contributions.map(item => <li key={item.id} className={s.item}>
          <strong>{item.personName} · {item.kind}</strong>
          <span>{(item.amountCents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })} · {item.status === "CONFIRMED" ? "Confirmada" : "Aguardando"}</span>
          {item.status !== "CONFIRMED" && <button type="button" className={s.primary} onClick={() => void send(`/church-life/contributions/${item.id}/confirm`, {}, "Recebimento confirmado. O caixa continua na Tesouraria.")}>Confirmar recebimento</button>}
        </li>)}</ul>
        {desk.contributions.length === 0 && <p className={s.muted}>Nenhuma contribuição informada, ou este perfil não confirma recebimentos.</p>}
      </section>

      <section className={s.card}>
        <h2>Kids</h2>
        <form className={s.form} onSubmit={(event: FormEvent<HTMLFormElement>) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          void send("/church-life/kids/rooms", { name: data.get("name"), ageLabel: data.get("ageLabel"), capacity: Number(data.get("capacity")) }, "Sala criada.");
        }}>
          <label>Sala<input name="name" required /></label>
          <label>Faixa etária<input name="ageLabel" required /></label>
          <label>Capacidade<input name="capacity" type="number" min={1} max={200} required /></label>
          <button className={s.primary} type="submit">Criar sala</button>
        </form>
        <ul className={s.list}>{desk.rooms.map(room => <li key={room.id} className={s.item}><strong>{room.name}</strong><span>{room.ageLabel} · até {room.capacity}</span></li>)}</ul>
        <ul className={s.list}>{desk.openKids.map(item => <li key={item.id} className={s.item}><strong>{item.childName}</strong><span>{item.roomName} · código {item.pickupCode}</span></li>)}</ul>
      </section>

      <section className={s.card}>
        <h2>Sentimento compartilhado</h2>
        <p className={s.muted}>Aparece só o que a pessoa autorizou.</p>
        <ul className={s.list}>{desk.pulse.map(item => <li key={item.id} className={s.item}><strong>{item.personName}</strong><span>{item.mood}{item.note ? ` · ${item.note}` : ""}</span></li>)}</ul>
        {desk.pulse.length === 0 && <p className={s.muted}>Nenhum registro compartilhado.</p>}
      </section>

      <section className={s.card}>
        <h2>Suporte</h2>
        <ul className={s.list}>{desk.support.map(item => <li key={item.id} className={s.item}>
          <strong>{item.personName} · {({ implantacao: "Implantação", uso: "Como usar", acesso: "Acesso", celula: "Célula", kids: "Kids", contribuicao: "Contribuição", outro: "Outro" } as Record<string, string>)[item.topic] ?? item.topic}</strong>
          <p>{item.body}</p>
          {item.reply ? <span>{item.reply}</span> : <form className={s.form} onSubmit={(event: FormEvent<HTMLFormElement>) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            void send(`/church-life/support/${item.id}/reply`, { reply: data.get("reply") }, "Resposta registrada.");
          }}>
            <label>Resposta<textarea name="reply" required rows={2} /></label>
            <button className={s.primary} type="submit">Responder</button>
          </form>}
        </li>)}</ul>
      </section>
    </div>
  </div>;
}
