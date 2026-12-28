"use client";

import { useEffect, useState } from "react";
import { apiGetPublic } from "../../lib/api";
import { PortalButton } from "../PortalButton";
import s from "../../app/home-institutional.module.css";

type PublicLife = {
  config: { communication: boolean; live: boolean; contribution: boolean };
  posts: { id: string; kind: string; title: string; body: string }[];
};

export function PublicLifeHomeCard() {
  const [life, setLife] = useState<PublicLife | null>(null);

  useEffect(() => {
    apiGetPublic<PublicLife>("/church-life/public").then(setLife).catch(() => setLife(null));
  }, []);

  const notice = life?.config.communication ? life.posts.find(post => post.kind === "NOTICE") : undefined;

  return <section className={s.purposes} id="vida-da-igreja" aria-labelledby="vida-title">
    <div className={s.purposesWrap}>
      <div className={s.purposesIntro}>
        <span>Site e aplicativo</span>
        <h2 id="vida-title">Vida da igreja</h2>
        <p>{notice ? notice.title : "Avisos, live, grupos, contribuição e o caminho para Kids, trilha e suporte ficam no site e no aplicativo."}</p>
        {notice && <p>{notice.body}</p>}
      </div>
      <div className={s.vidaActions}>
        <PortalButton href="/vida/">Abrir a vida da igreja</PortalButton>
        {life?.config.contribution && <PortalButton href="/vida/#contribuir" variant="text">Ver a chave PIX</PortalButton>}
        {life?.config.live && <PortalButton href="/vida/#live" variant="text">Acompanhar o culto</PortalButton>}
      </div>
    </div>
  </section>;
}
