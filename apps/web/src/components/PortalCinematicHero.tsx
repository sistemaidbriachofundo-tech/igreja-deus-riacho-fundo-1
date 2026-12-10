"use client";

import { useEffect, useState } from "react";
import { usePublishedSiteLayout } from "../lib/use-published-site-layout";
import { PORTAL_CAMPAIGN_IMAGE, resolveSitePhoto } from "../lib/site-layout";
import { familyService, nextPublicService, sundayServices } from "../lib/public-service-schedule";
import { parsePublishedHome } from "../lib/portal-live-data";
import { usePublishedResource } from "../lib/use-published-resource";
import { PortalGlyph } from "./PortalGlyph";
import { PortalBroadcastHeroLink } from "./PortalBroadcast";
import { PortalMissionText } from "./PortalMissionText";
import s from "./portal-cinematic-hero.module.css";

const directions = "https://www.waze.com/pt-BR/live-map/directions/igreja-de-deus-no-brasil-qs-12-riacho-fundo-1?to=place.w.204473961.2044608539.1892048";

export function PortalCinematicHero() {
  const { hero, appearance } = usePublishedSiteLayout();
  const isCampaignPhoto = hero.imageUrl === PORTAL_CAMPAIGN_IMAGE;
  const home = usePublishedResource("/public/home", parsePublishedHome);
  const notice = home.data?.banners.find(banner => banner.slug === "aviso-cultos" && banner.summary);
  const [next, setNext] = useState<ReturnType<typeof nextPublicService>>();
  useEffect(() => {
    const update = () => setNext(nextPublicService(new Date()));
    update();
    const interval = window.setInterval(update, 60_000);
    return () => window.clearInterval(interval);
  }, []);
  return (
    <>
      <section id="inicio" className={s.hero} data-appearance={appearance} aria-labelledby="hero-title">
        <div className={s.photo}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={resolveSitePhoto(hero.imageUrl)} alt={isCampaignPhoto ? "Duas pessoas com microfones diante da Igreja de Deus no Riacho Fundo I" : ""} width={isCampaignPhoto ? 1678 : undefined} height={isCampaignPhoto ? 937 : undefined} fetchPriority="high" />
        </div>
        <div className={s.layout}><div className={s.intro}>
          <h1 id="hero-title" tabIndex={-1} className={s.headline}><PortalMissionText text={hero.description} /></h1>
        </div></div>
      </section>
      <section className={s.visitBar} aria-label="Horários dos cultos, endereço e grupos de amizade">
        <div className={s.visitInner}>
          <div className={s.visitCell} data-next={next?.clock === familyService.clock && !notice || undefined}>
            <PortalGlyph name="calendar" />
            <div><span>Toda quinta-feira</span><a className={s.primaryVisit} href="#agenda">{familyService.name} · <time dateTime={familyService.clock}>{familyService.label}</time></a></div>
          </div>
          <div className={s.visitCell} data-next={next?.day === "Domingo" && !notice || undefined}>
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l4 2"/></svg>
            <div><span>Todo domingo</span><strong>{sundayServices.map((service, index) => <span className={s.inlineTime} key={service.clock}>{index > 0 ? " e " : ""}<time dateTime={service.clock}>{service.label}</time></span>)}</strong></div>
          </div>
          <div className={s.visitCell}>
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"><path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/></svg>
            <div><span>Venha nos visitar</span><strong>QS 12, Riacho Fundo I</strong></div>
            <a className={s.direction} href={directions} target="_blank" rel="noopener noreferrer">Como chegar <span aria-hidden="true">›</span></a>
          </div>
          <div className={s.visitCell}>
            <PortalGlyph name="users" />
            <div><span>Grupos de Amizade</span><a className={s.primaryVisit} href="#grupos-de-amizade">Encontre seu grupo <b aria-hidden="true">›</b></a></div>
          </div>
        </div>
        {notice && <aside className={s.announcement} aria-label="Aviso de culto"><strong>{notice.title}</strong><span>{notice.summary}</span></aside>}
        <div className={s.liveAction}><PortalBroadcastHeroLink /></div>
      </section>
    </>
  );
}
