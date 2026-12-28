"use client";

import { useEffect, useState } from "react";
import { apiGetPublic } from "../../lib/api";
import { withBasePath } from "../../lib/paths";
import { PortalBroadcastProvider, PortalBroadcastSection } from "../PortalBroadcast";
import { PortalFaithGallery } from "../PortalFaithGallery";
import { PortalVideoShowcase } from "../PortalVideoShowcase";
import { PublishedAgenda } from "../PublicLiveSections";
import { PublishedFriendshipGroups } from "../PublishedFriendshipGroups";
import { PublishedSiteLayoutProvider } from "../../lib/use-published-site-layout";
import { ChurchInstitutionalStory } from "./ChurchInstitutionalStory";
import s from "./church-life.module.css";

type PublicLife = {
  churchName: string;
  config: {
    communication: boolean; content: boolean; live: boolean; contribution: boolean; cells: boolean;
    kids: boolean; pulse: boolean; tracks: boolean; support: boolean;
    welcomeTitle: string; welcomeBody: string; liveFallbackUrl: string;
    usageSteps: { title: string; body: string }[];
  };
  posts: { id: string; kind: string; title: string; body: string; mediaUrl: string | null }[];
  receivingAccounts: { id: string; displayName: string; pixKey: string }[];
};

export function PublicChurchLife() {
  const [life, setLife] = useState<PublicLife>();
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    apiGetPublic<PublicLife>("/church-life/public")
      .then(setLife)
      .catch(() => setError("Não foi possível abrir a vida da igreja agora."));
  }, []);

  useEffect(() => {
    if (!life) return;
    const scrollToHash = () => {
      const id = decodeURIComponent(window.location.hash.replace(/^#/, ""));
      if (!id) return;
      document.getElementById(id)?.scrollIntoView({ block: "start" });
    };
    const frame = window.requestAnimationFrame(scrollToHash);
    window.addEventListener("hashchange", scrollToHash);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("hashchange", scrollToHash);
    };
  }, [life]);

  if (!life && !error) return <p className={s.notice}>Abrindo a vida da igreja…</p>;
  if (!life) return <p className={s.error}>{error}</p>;

  const notices = life.posts.filter(post => post.kind === "NOTICE");
  const contents = life.posts.filter(post => post.kind === "CONTENT");
  const guides = life.posts.filter(post => post.kind === "GUIDE");
  const login = (section: string) => withBasePath(`/login/?vida=${section}`);

  return <PublishedSiteLayoutProvider><PortalBroadcastProvider><div className={s.page}>
    <section className={s.hero}>
      <p className={s.kicker}>{life.churchName}</p>
      <h1>{life.config.welcomeTitle}</h1>
      <p>{life.config.welcomeBody}</p>
      <div className={s.actions}>
        <a className={s.chipOn} href={login("inicio")}>Entrar no aplicativo</a>
        <a className={s.chip} href={withBasePath("/app/vida/")}>Abrir no aplicativo</a>
      </div>
    </section>

    <nav className={s.jump} aria-label="Nesta página">
      {(life.config.communication || life.config.content) && <a href="#avisos">Avisos</a>}
      {life.config.live && <a href="#live">Culto</a>}
      <a href="#quem-somos-vida">Igreja</a>
      <a href="#agenda-vida">Agenda</a>
      {life.config.cells && <a href="#grupos-de-amizade">Grupos</a>}
      {life.config.contribution && <a href="#contribuir">Contribuir</a>}
      {(life.config.kids || life.config.pulse || life.config.tracks) && <a href="#familia">Família</a>}
      {life.config.support && <a href="#ajuda">Ajuda</a>}
    </nav>

    {(life.config.communication || life.config.content) && <div className={s.grid} id="avisos">
      {life.config.communication && <section className={s.card}>
        <h2>Comunicação</h2>
        <ul className={s.list}>{notices.map(post => <li key={post.id} className={s.item}><strong>{post.title}</strong><p>{post.body}</p></li>)}</ul>
        {notices.length === 0 && <p className={s.muted}>Nenhum aviso publicado agora.</p>}
      </section>}
      {life.config.content && <section className={s.card}>
        <h2>Conteúdo</h2>
        <ul className={s.list}>{contents.map(post => <li key={post.id} className={s.item}><strong>{post.title}</strong><p>{post.body}</p>{post.mediaUrl && <a href={post.mediaUrl}>Abrir conteúdo</a>}</li>)}</ul>
        {contents.length === 0 && <p className={s.muted}>Os conteúdos publicados aparecem aqui.</p>}
      </section>}
    </div>}

    {life.config.live && <section className={s.card} id="live">
      <h2>Live</h2>
      <p className={s.muted}>A transmissão do culto também aparece na página inicial quando está no ar.</p>
      <p className={s.actions}><a className={s.primary} href={life.config.liveFallbackUrl}>Assistir no canal</a></p>
    </section>}
    {life.config.live && <PortalBroadcastSection />}

    <div id="quem-somos-vida"><ChurchInstitutionalStory /></div>

    <section className={s.card} id="agenda-vida">
      <h2>Agenda</h2>
      <PublishedAgenda />
    </section>

    {life.config.cells && <PublishedFriendshipGroups />}

    {life.config.contribution && <section className={s.card} id="contribuir">
      <h2>Contribuir</h2>
      <p className={s.muted}>A chave PIX é pública. O registro da contribuição e a confirmação da tesouraria acontecem depois do login. Nada é marcado como pago sozinho.</p>
      {life.receivingAccounts.map(account => <div key={account.id} className={s.pix}>
        <div><strong>{account.displayName}</strong><div><code>{account.pixKey}</code></div></div>
        <button type="button" className={s.chipOn} onClick={() => void navigator.clipboard.writeText(account.pixKey).then(() => setCopied(true))}>Copiar PIX</button>
      </div>)}
      {copied && <p className={s.ok} role="status">Chave PIX copiada.</p>}
      {life.receivingAccounts.length === 0 && <p className={s.muted}>A tesouraria ainda não publicou uma chave PIX.</p>}
      <p><a className={s.primary} href={login("contribuir")}>Entrar para informar a contribuição</a></p>
    </section>}

    <div className={s.grid} id="familia">
      {life.config.kids && <section className={s.card}>
        <h2>Kids</h2>
        <p className={s.muted}>O check-in e o código de retirada ficam com o responsável, depois do login. Os dados da criança não aparecem no site público.</p>
        <a className={s.primary} href={login("kids")}>Entrar para o Kids</a>
      </section>}
      {life.config.pulse && <section className={s.card}>
        <h2>Sentimento</h2>
        <p className={s.muted}>O registro pessoal fica no aplicativo. A pastoral só vê o que a pessoa autorizar.</p>
        <a className={s.primary} href={login("sentimento")}>Entrar para registrar</a>
      </section>}
      {life.config.tracks && <section className={s.card}>
        <h2>Trilha</h2>
        <p className={s.muted}>A trilha de conexão continua no aplicativo, no ritmo de cada pessoa.</p>
        <a className={s.primary} href={login("trilha")}>Entrar para a trilha</a>
      </section>}
      {life.config.support && <section className={s.card} id="ajuda">
        <h2>Ajuda e método de uso</h2>
        <ol className={s.steps}>{life.config.usageSteps.map(step => <li key={step.title}><div><strong>{step.title}</strong><p className={s.muted}>{step.body}</p></div></li>)}</ol>
        <ul className={s.list}>{guides.map(post => <li key={post.id} className={s.item}><strong>{post.title}</strong><p>{post.body}</p></li>)}</ul>
        <a className={s.primary} href={login("ajuda")}>Entrar para pedir suporte</a>
      </section>}
    </div>

    <PortalFaithGallery />
    <PortalVideoShowcase />
  </div></PortalBroadcastProvider></PublishedSiteLayoutProvider>;
}
