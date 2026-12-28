"use client";

import { PortalFaithGallery } from "../PortalFaithGallery";
import { PortalVideoShowcase } from "../PortalVideoShowcase";
import { PublishedAgenda } from "../PublicLiveSections";
import { PublishedSiteLayoutProvider } from "../../lib/use-published-site-layout";
import { withBasePath } from "../../lib/paths";
import { ChurchInstitutionalStory } from "./ChurchInstitutionalStory";
import s from "./church-life.module.css";

export function ChurchSitePanel({ pane }: { pane: "igreja" | "agenda" | "videos" }) {
  return <PublishedSiteLayoutProvider>
    {pane === "igreja" && <div className={s.stack}>
      <ChurchInstitutionalStory />
      <PortalFaithGallery />
      <p><a href={withBasePath("/#quem-somos")}>Ver esta seção no site</a></p>
    </div>}
    {pane === "agenda" && <section className={s.card}>
      <h2>Agenda</h2>
      <PublishedAgenda />
      <p><a href={withBasePath("/#agenda")}>Ver a agenda no site</a></p>
    </section>}
    {pane === "videos" && <section className={s.card}>
      <h2>Vídeos</h2>
      <PortalVideoShowcase />
      <p><a href={withBasePath("/#videos")}>Ver os vídeos no site</a></p>
    </section>}
  </PublishedSiteLayoutProvider>;
}
