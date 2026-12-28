"use client";

import { instagramUrl } from "../../lib/portal-content";
import { withBasePath } from "../../lib/paths";
import { PortalIdentityPhoto } from "../PortalIdentityPhoto";
import s from "./church-life.module.css";

const purposes = [
  { title: "Adoração", description: "Celebrar a Deus." },
  { title: "Comunhão", description: "Pertencer e caminhar juntos." },
  { title: "Discipulado", description: "Crescer na Palavra e na fé." },
  { title: "Serviço", description: "Cuidar das pessoas." },
  { title: "Evangelização e missão", description: "Compartilhar a esperança." },
];

export function ChurchInstitutionalStory() {
  return <>
    <section className={s.card}>
      <h2>Quem somos</h2>
      <div className={s.siteStory}>
        <PortalIdentityPhoto />
        <div>
          <p>A Igreja de Deus está no Riacho Fundo I desde 1993. Nossa missão é amar a Deus, fortalecer famílias e servir com propósito.</p>
          <p>Queremos ser uma igreja bíblica, acolhedora e cheia do Espírito Santo, que forma discípulos e impacta a cidade e as nações.</p>
          <p>No domingo, a recepção recebe você na entrada. Na Sala de Comunhão, podemos nos conhecer melhor e conversar sobre os Primeiros Passos.</p>
          <p className={s.muted}><strong>A.C.O.L.H.E.R.</strong> reúne Amor, Comunhão, Obediência, Liderança, Honra, Excelência e Restauração.</p>
        </div>
      </div>
    </section>
    <section className={s.card}>
      <h2>Nossa fé se transforma em cuidado.</h2>
      <p className={s.muted}>Os cinco propósitos da igreja dão direção à forma como nos reunimos, cuidamos e servimos.</p>
      <ul className={s.purposeList}>
        {purposes.map(purpose => <li key={purpose.title}><strong>{purpose.title}</strong><span>{purpose.description}</span></li>)}
      </ul>
    </section>
    <section className={s.card}>
      <h2>Siga as nossas redes sociais</h2>
      <p className={s.muted}>Acompanhe os avisos e os encontros da igreja pelo Instagram.</p>
      <p><a className={s.primary} href={instagramUrl} target="_blank" rel="noopener noreferrer">Instagram · @idbriacho_</a></p>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className={s.socialPhoto} src={withBasePath("/images/instagram-riacho.webp")} width={920} height={920} loading="lazy" decoding="async" alt="Perfil @idbriacho_ aberto no Instagram em um celular" />
    </section>
  </>;
}
