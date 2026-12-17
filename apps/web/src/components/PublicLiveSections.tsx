"use client";

import { sortByName } from "@idbrf/shared";
import { familyService, sundayServices } from "../lib/public-service-schedule";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { PortalSectionLink } from "./PublicSectionLink";
import { instagramUrl } from "../lib/portal-content";
import {
  currentPublishedEvents, formatPortalDate, resolvePublishedImage,
  parsePublishedEvents, parsePublishedHome, parsePublishedMinistryDetail,
  type PublishedEvent, type PublishedNews,
} from "../lib/portal-live-data";
import { usePublishedResource } from "../lib/use-published-resource";
import s from "./public-live.module.css";

function EventLine({ event }: { event: PublishedEvent }) {
  const date = formatPortalDate(event.startsAt);
  return (
    <article className={s.eventLine}>
      <div className={s.eventCalendar} aria-label={date.dayAndTime}>
        <strong>{date.day}</strong><span>{date.month}</span>
      </div>
      <div className={s.eventBody}>
        <span className={s.meta}>ENCONTRO CONFIRMADO <span aria-hidden="true">•</span> {date.dayAndTime}</span>
        <h3>{event.name}</h3>
        {event.description && <p>{event.description}</p>}
        {event.locationText && <span className={s.place}>LOCAL: {event.locationText}</span>}
      </div>
      <span className={s.confirmed} aria-label="Publicado pela igreja">✓</span>
    </article>
  );
}

function VisitFallback({ compact = false }: { compact?: boolean }) {
  return <div className={compact ? s.fallbackCompact : s.fallback}>
    <span className={s.fallbackSymbol} aria-hidden="true">✳</span>
    <strong>Programação em atualização</strong>
    <p>Os próximos encontros aparecem aqui quando forem confirmados e publicados pela igreja. Para informações atuais, consulte os canais da comunidade.</p>
    <div className={s.fallbackLinks}>
      <PortalSectionLink sectionId="quem-somos">Conheça nossa igreja <span aria-hidden="true">↗</span></PortalSectionLink>
      <a href={instagramUrl} rel="noopener noreferrer" target="_blank">Acompanhe os avisos <span aria-hidden="true">↗</span></a>
    </div>
  </div>;
}

export function PublishedHomeSpotlight() {
  const { status, data } = usePublishedResource("/public/home", parsePublishedHome);
  const events = data ? currentPublishedEvents(data.featuredEvents).slice(0, 3) : [];
  const news = data?.contentBlocks.filter((item) => item.kind === "NEWS").slice(0, 2) ?? [];
  return (
    <section className={s.spotlight} id="acontece" aria-labelledby="live-home-title">
      <div className={s.spotlightHeading}>
        <div><span className={s.overline}>05 / NOSSA IGREJA EM MOVIMENTO</span><h2 id="live-home-title">O que está <em>acontecendo.</em></h2></div>
        <p>Um espaço para acompanhar a vida da comunidade. Aqui aparecem apenas informações oficialmente publicadas.</p>
      </div>
      <div className={s.spotlightGrid}>
        <div className={s.spotlightAgenda}>
          <div className={s.columnHeading}><span>AGENDA</span><PortalSectionLink sectionId="agenda">Ver programação <span aria-hidden="true">↗</span></PortalSectionLink></div>
          {events.length > 0 ? events.map((event) => <EventLine event={event} key={event.id} />) :
            status === "loading" ? <p className={s.loading} role="status">Consultando programação publicada…</p> :
            <VisitFallback compact />}
        </div>
        <div className={s.spotlightNews}>
          <div className={s.columnHeading}><span>NOTÍCIAS E HISTÓRIAS</span><PortalSectionLink sectionId="agenda">Ver agenda <span aria-hidden="true">↗</span></PortalSectionLink></div>
          {news.length > 0 ? news.map((item, index) =>
            <article className={s.newsTeaser} key={item.id}>
              <span className={s.newsNumber}>0{index + 1}</span>
              <div><span className={s.meta}>PUBLICAÇÃO DA IGREJA</span><h3>{item.title}</h3>{item.summary && <p>{item.summary}</p>}</div>
            </article>
          ) : <div className={s.newsEmpty}><strong>Histórias que merecem ser contadas.</strong><p>Notícias e testemunhos autorizados serão publicados aqui. Enquanto isso, conheça a nossa comunidade.</p><PortalSectionLink sectionId="quem-somos">Nossa história <span aria-hidden="true">↗</span></PortalSectionLink></div>}
        </div>
      </div>
    </section>
  );
}

export function PublishedAgenda() {
  const { status, data } = usePublishedResource("/public/events", parsePublishedEvents);
  const events = useMemo(() => currentPublishedEvents(data ?? []), [data]);

  return (
    <div className={s.visitAgenda}>
      <h2 id="agenda-title" tabIndex={-1}>Agenda</h2>
      <section className={s.visitSchedule} aria-labelledby="weekly-services">
        <h3 id="weekly-services">Cultos da semana</h3>
        <div className={s.serviceGroups}>
          <article className={s.familyService}>
            <div><span>Toda quinta-feira</span><h4>{familyService.name}</h4></div>
            <time dateTime={familyService.clock}>{familyService.label}</time>
          </article>
          <article className={s.sundayServices}>
            <h4>Todo domingo</h4>
            <ul>{sundayServices.map(service => <li key={service.clock}><span>{service.shift}</span><time dateTime={service.clock}>{service.label}</time></li>)}</ul>
          </article>
        </div>
      </section>
      {status !== "unavailable" && (
        <section className={s.upcomingEvents} aria-labelledby="upcoming-events-title">
          {events.length > 0 ? <AgendaEventStrip events={events} /> : <>
            <h3 id="upcoming-events-title">Próximos eventos</h3>
            {status === "loading" && <p className={s.agendaStatus} role="status">Carregando eventos…</p>}
            {status === "ready" && <p className={s.agendaStatus}>Nenhum evento previsto no momento.</p>}
          </>}
        </section>
      )}
    </div>
  );
}

export function AgendaEventStrip({ events }: { events: PublishedEvent[] }) {
  const listRef = useRef<HTMLUListElement>(null);
  const [position, setPosition] = useState({ before: false, after: false, index: 1 });

  function updatePosition() {
    const list = listRef.current;
    if (!list) return;
    const first = list.children.item(0) as HTMLElement | null;
    const second = list.children.item(1) as HTMLElement | null;
    const step = first && second ? second.offsetLeft - first.offsetLeft : list.clientWidth;
    const index = Math.max(1, Math.min(events.length, Math.round(list.scrollLeft / Math.max(step, 1)) + 1));
    const before = list.scrollLeft > 1;
    const after = list.scrollLeft + list.clientWidth < list.scrollWidth - 1;
    setPosition(previous => previous.before === before && previous.after === after && previous.index === index
      ? previous : { before, after, index });
  }

  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const observer = new ResizeObserver(updatePosition);
    observer.observe(list);
    if (list.children[0]) observer.observe(list.children[0]);
    updatePosition();
    return () => observer.disconnect();
  }, [events.length]);

  function move(direction: -1 | 1) {
    const list = listRef.current;
    const first = list?.children[0];
    const second = list?.children[1];
    if (!list || !first || !second) return;
    const step = second.getBoundingClientRect().left - first.getBoundingClientRect().left;
    list.scrollBy({ left: direction * step, behavior: "smooth" });
  }

  return (
    <>
      <div className={s.agendaEventHeading}>
        <div className={s.agendaEventIntro}>
          <span className={s.agendaEventEyebrow}>ACONTECE NA NOSSA IGREJA</span>
          <h3 id="upcoming-events-title">Próximos eventos</h3>
          <p>Encontros para viver e compartilhar.</p>
        </div>
        <div className={s.agendaEventNavigation}>
          <span className={s.agendaEventCount} aria-live="polite">
            <strong>{String(position.index).padStart(2, "0")}</strong> / {String(events.length).padStart(2, "0")}
          </span>
          {(position.before || position.after) && (
            <div className={s.agendaEventControls}>
              <button type="button" aria-label="Eventos anteriores" aria-controls="agenda-events" disabled={!position.before} onClick={() => move(-1)}>
                <span aria-hidden="true">←</span>
              </button>
              <button type="button" aria-label="Próximos eventos da lista" aria-controls="agenda-events" disabled={!position.after} onClick={() => move(1)}>
                <span aria-hidden="true">→</span>
              </button>
            </div>
          )}
        </div>
      </div>
      <ul ref={listRef} id="agenda-events" className={s.eventStrip} aria-labelledby="upcoming-events-title" role="list" onScroll={updatePosition}>
        {events.map(event => <li key={event.id}><AgendaEvent event={event} /></li>)}
      </ul>
      {events.length > 1 && <p className={s.agendaEventHint}>Deslize para explorar os próximos encontros.</p>}
    </>
  );
}

export function AgendaEvent({ event }: { event: PublishedEvent }) {
  const date = formatPortalDate(event.startsAt);
  const titleId = "agenda-event-" + encodeURIComponent(event.id);

  return (
    <article className={s.visitEvent} aria-labelledby={titleId}>
      <div className={s.agendaEventImage} data-empty-image={!event.imageUrl}>
        {event.imageUrl ? (
          /* eslint-disable-next-line @next/next/no-img-element */
          <img src={event.imageUrl} alt="" loading="lazy" decoding="async" />
        ) : (
          <span className={s.agendaEventArtwork} aria-hidden="true">IGREJA DE DEUS <small>RIACHO FUNDO I</small></span>
        )}
        <span className={s.agendaEventType} data-open={event.registrationOpen === true}>
          {event.registrationOpen === true ? "Inscrições abertas" : "Evento da igreja"}
        </span>
      </div>
      <div className={s.agendaEventContent}>
        <time className={s.agendaEventDate} dateTime={event.startsAt}>
          <span className={s.agendaDateBlock} aria-hidden="true"><strong>{date.day}</strong><span>{date.month}</span></span>
          <span className={s.agendaDateText}>{date.dayAndTime}</span>
        </time>
        <h4 id={titleId} title={event.name}>{event.name}</h4>
        {event.locationText && <p className={s.agendaEventLocation} title={event.locationText}>{event.locationText}</p>}
        {event.description && <p className={s.agendaEventDescription}>{event.description}</p>}
        {event.registrationOpen === true && <Link className={s.agendaEventAction}
          href={"/eventos/inscricao/?evento=" + encodeURIComponent(event.slug)} aria-label={"Inscrever-se em " + event.name}>
          Ver evento e inscrever-se <span aria-hidden="true">→</span>
        </Link>}
        {event.registrationOpen === false && <span className={s.agendaEventStatus}>Inscrições indisponíveis</span>}
      </div>
    </article>
  );
}

export function PublishedMinistryInfo({ slug }: { slug: string }) {
  const { status, data } = usePublishedResource("/public/ministries/" + slug, parsePublishedMinistryDetail);
  const valid = data?.slug === slug ? data : null;
  const upcoming = valid ? currentPublishedEvents(valid.relatedEvents) : [];
  const hasDetails = Boolean(valid && (
    valid.scheduleText || valid.participationInfo || valid.leadership.length || upcoming.length || valid.relatedContent.length || valid.galleryUrls.length || valid.coverImageUrl
  ));
  return (
    <section className={s.ministryLive} aria-label="Informações publicadas pelo ministério">
      <div className={s.ministryLiveHead}>
        <span className={s.overline}>INFORMAÇÕES OFICIAIS</span>
        <h2>Por dentro do <em>ministério.</em></h2>
        <p>Acompanhe as informações aprovadas para publicação pela liderança.</p>
      </div>
      {status === "loading" && <p role="status" className={s.loading}>Consultando informações publicadas…</p>}
      {status !== "loading" && !hasDetails && <div className={s.ministryEmpty}>
        <strong>Detalhes em preparação</strong>
        <p>Equipe, próximos encontros e horários serão exibidos assim que forem confirmados. Você já pode se conectar e conhecer o ministério.</p>
        <PortalSectionLink sectionId="quem-somos">Quero conhecer <span aria-hidden="true">↗</span></PortalSectionLink>
      </div>}
      {hasDetails && valid && <div className={s.ministryLiveGrid}>
        <div>
          {valid.scheduleText && <div className={s.ministryDatum}><span>ENCONTROS</span><p>{valid.scheduleText}</p></div>}
          {valid.participationInfo && <div className={s.ministryDatum}><span>COMO PARTICIPAR</span><p>{valid.participationInfo}</p></div>}
          {valid.leadership.length > 0 && <div className={s.ministryDatum}><span>EQUIPE DE LIDERANÇA</span>
            <ul>{sortByName(valid.leadership, person => person.displayName).map((person, i) => <li key={person.displayName + i}><strong>{person.displayName}</strong><small>{person.roleTitle}</small></li>)}</ul>
          </div>}
        </div>
        <div className={s.related}>
          <span className={s.meta}>ATUALIZAÇÕES DO MINISTÉRIO</span>
          {upcoming.map((event) => <EventLine key={event.id} event={event} />)}
          {valid.relatedContent.map((content) => <article key={content.id} className={s.relatedItem}>
            <strong>{content.title}</strong>
            {content.summary && <p>{content.summary}</p>}
          </article>)}
          {!upcoming.length && !valid.relatedContent.length && <p>Novidades e próximos encontros serão publicados aqui.</p>}
        </div>
      </div>}
      {valid && (valid.coverImageUrl || valid.galleryUrls.length > 0) && <div className={s.ministryGallery} aria-label="Imagens publicadas e autorizadas do ministério">
        {[...(valid.coverImageUrl ? [valid.coverImageUrl] : []), ...valid.galleryUrls].slice(0, 6).map((url, index) => (
          <figure key={url + index}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={url} alt={"Registro autorizado do ministério " + valid.name + " — foto " + (index + 1)} loading="lazy" />
            <figcaption>GALERIA DA COMUNIDADE · FOTO AUTORIZADA</figcaption>
          </figure>
        ))}
      </div>}
    </section>
  );
}

export function PublishedNewsPage() {
  const { status, data } = usePublishedResource("/public/home", parsePublishedHome);
  const news = (data?.contentBlocks ?? []).filter((item) => item.kind === "NEWS");
  return (
    <section className={s.newsPage} aria-labelledby="news-title">
      <div className={s.newsPageIntro}>
        <span className={s.overline}>HISTÓRIAS • COMUNIDADE • NOVIDADES</span>
        <h2 id="news-title">Nossa igreja <em>em movimento.</em></h2>
        <p>Um registro do que Deus está fazendo entre nós, com conteúdos revisados antes da publicação.</p>
      </div>
      {status === "loading" && <p role="status" className={s.loading}>Consultando conteúdos publicados…</p>}
      {status !== "loading" && news.length === 0 && <div className={s.newsEmptyWide}>
        <span aria-hidden="true">✳</span><strong>Nossas próximas histórias começam aqui.</strong>
        <p>Estamos preparando um espaço de notícias da comunidade. Enquanto isso, conheça a igreja e os ministérios.</p>
        <Link href="/ministerios/">Conhecer ministérios <span aria-hidden="true">↗</span></Link>
      </div>}
      {news.length > 0 && <div className={s.newsList}>{news.map((item, i) => <NewsArticle item={item} index={i} key={item.id} />)}</div>}
    </section>
  );
}

function NewsArticle({ item, index }: { item: PublishedNews; index: number }) {
  const date = item.publishedAt ? new Intl.DateTimeFormat("pt-BR", { day:"2-digit", month:"long", year:"numeric",timeZone:"America/Sao_Paulo" }).format(new Date(item.publishedAt)) : null;
  return <details className={s.newsArticle}>
    <summary>
      <span>0{index + 1} / NOTÍCIAS</span>
      <div><h3>{item.title}</h3>{item.summary && <p>{item.summary}</p>}</div>
      <span className={s.newsExpand} aria-hidden="true">+</span>
    </summary>
    <div className={s.newsContent}>
      {item.imageUrl && <figure className={s.articleMedia}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={item.imageUrl} alt={"Imagem autorizada da publicação " + item.title} loading="lazy" />
      </figure>}
      {date && <span>Publicado em {date}</span>}
      {item.body ? <p>{item.body}</p> : <p>{item.summary ?? "Informações em atualização."}</p>}
    </div>
  </details>;
}
