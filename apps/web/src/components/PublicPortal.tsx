import Link from "next/link";
import type { ReactNode } from "react";
import { instagramUrl, youtubeChannelUrl, ministries, type PortalEvent, type PortalMinistry } from "../lib/portal-content";
import { withBasePath } from "../lib/paths";
import { officialLogoAsset } from "../lib/brand";
import s from "./public-portal.module.css";
import { MobilePortalMenu } from "./MobilePortalMenu";
import { PortalDesktopNavigation } from "./PortalDesktopNavigation";
import { UIIcon } from "./ui/UIIcon";
import { PortalButton } from "./PortalButton";
import { PortalBroadcastHeaderLink, PortalBroadcastProvider } from "./PortalBroadcast";
import { PublicHashFocus, PortalSectionLink, type PublicSectionId } from "./PublicSectionLink";
import d from "./portal-design-system.module.css";

export { s as portalStyles };

function Logo({ inverse = false }: { inverse?: boolean }) {
  return (
    <Link href="/" className={`${inverse ? s.brandInverse : s.brand} ${d.brand}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={withBasePath(officialLogoAsset)} alt="" width={48} height={48} className={s.logo} />
      <span><strong>IGREJA DE DEUS</strong>{" "}<small>RIACHO FUNDO I</small></span>
    </Link>
  );
}

const navigation = [
  { href: "/#inicio", label: "Início" },
  { href: "/#quem-somos", label: "Quem somos" },
  { href: "/#agenda", label: "Agenda" },
  { href: "/#grupos-de-amizade", label: "Grupos de Amizade" },
  { href: "/vida/", label: "Vida da igreja" },
];

type AccountLink = { href: string; label: string };
const defaultAccountLink: AccountLink = { href: "/login/", label: "Login" };

export function PortalHeader({
  light = false, overlay = false, section, accountLink = defaultAccountLink,
}: {
  light?: boolean; overlay?: boolean; section?: PublicSectionId; accountLink?: AccountLink;
}) {
  return (
    <header className={d.masthead} id="topo" data-appearance={light ? "light" : "dark"} data-overlay={overlay || undefined}>
      <div className={d.mastheadInner}>
        <Logo inverse />
        <PortalDesktopNavigation section={section} />
        <div className={d.headerControls}>
          {!light && <PortalBroadcastHeaderLink home={overlay} />}
          <Link href={accountLink.href} className={d.headerLogin}>
            {!light && <UIIcon name="badge" size={17} />}{accountLink.label}
          </Link>
          <MobilePortalMenu links={light ? [...navigation, accountLink] : navigation} section={section} />
        </div>
      </div>
    </header>
  );
}

export function PortalFooter({ accountLink }: { accountLink?: AccountLink } = {}) {
  return (
    <footer className={`${s.footer} ${d.footer}`}>
      <div className={s.footerTop}>
        <div className={s.footerAbout}>
          <Logo inverse />
          <p>Riacho Fundo I · Brasília, DF</p>
        </div>
        <nav className={s.footerLinks} aria-label="Navegação do rodapé">
          <div><span className={s.footerLabel}>Site</span>
            <PortalSectionLink sectionId="inicio">Início</PortalSectionLink>
            <PortalSectionLink sectionId="quem-somos">Quem somos</PortalSectionLink>
            <PortalSectionLink sectionId="agenda">Agenda</PortalSectionLink>
            <PortalSectionLink sectionId="grupos-de-amizade">Grupos de Amizade</PortalSectionLink>
            <Link href="/vida/">Vida da igreja</Link>
            {accountLink ? <Link href={accountLink.href}>{accountLink.label}</Link> : <Link href="/login/">Login</Link>}
            <Link href="/privacidade/">Privacidade</Link>
            <Link href="/excluir-conta/">Excluir conta</Link>
          </div>
          <div><span className={s.footerLabel}>Redes sociais</span>
            <a href={youtubeChannelUrl} target="_blank" rel="noopener noreferrer">YouTube</a>
            <a href={instagramUrl} target="_blank" rel="noopener noreferrer">Instagram</a>
          </div>
        </nav>
      </div>
      <div className={s.footerBottom}><span>© 2026 Igreja de Deus · Riacho Fundo I</span></div>
    </footer>
  );
}

export function PublicPage({
  children, lightHeader = false, overlayHeader = false, section, accountLink,
}: {
  children: ReactNode; lightHeader?: boolean; overlayHeader?: boolean;
  section?: PublicSectionId; accountLink?: AccountLink;
}) {
  return (
    <PortalBroadcastProvider>
      <div className={`${s.portal} ${d.theme}`}>
        <a className={s.skipLink} href="#conteudo">Pular para o conteúdo</a>
        <PortalHeader light={lightHeader} overlay={overlayHeader} section={section} accountLink={accountLink} />
        <PublicHashFocus />
        {children}
        <PortalFooter accountLink={accountLink} />
      </div>
    </PortalBroadcastProvider>
  );
}

export function Eyebrow({ children, light = false }: { children: ReactNode; light?: boolean }) {
  return <span className={light ? s.eyebrowLight : s.eyebrow}><span className={s.eyebrowDot} />{children}</span>;
}

export function SectionHeading({ id, eyebrow, title, description, href, linkLabel }: { id?: string; eyebrow: string; title: string; description?: string; href?: string; linkLabel?: string }) {
  return <div className={s.sectionHeading}><div><Eyebrow>{eyebrow}</Eyebrow><h2 id={id}>{title}</h2>{description && <p>{description}</p>}</div>{href && <Link href={href} className={s.textLink}>{linkLabel || "Ver mais"} <span aria-hidden="true">↗</span></Link>}</div>;
}

export function MinistryCard({ ministry, index }: { ministry: PortalMinistry; featured?: boolean; index: number }) {
  const decorativeImage = ministry.slug === "atmosfera" ? (
    <span className={s.atmosphereArtwork} aria-hidden="true" />
  ) : ministry.slug === "homens" || ministry.slug === "mulheres" ? (
    <span className={s.ministryArtwork} data-tone={ministry.tone} aria-hidden="true"><span>{ministry.name}</span></span>
  ) : (
    /* eslint-disable-next-line @next/next/no-img-element */
    <img src={withBasePath(ministry.image)} alt="" loading="lazy" className={s.journeyPortraitImage} />
  );

  return (
    <Link href={"/ministerios/" + ministry.slug + "/"} className={s.ministryJourneyItem} data-tone={ministry.tone}>
      <span className={s.journeyNumber}>0{index + 1}</span>
      <span className={s.journeyName}>
        <span className={s.journeyKicker}>{ministry.eyebrow}</span>
        <strong>{ministry.name}</strong>
      </span>
      <span className={s.journeyPortrait} aria-hidden="true">{decorativeImage}</span>
      <span className={s.journeySummary}>{ministry.summary}</span>
      <span className={s.journeyArrow} aria-hidden="true">↗</span>
    </Link>
  );
}

export function MinistryGrid({ showAll = true }: { showAll?: boolean }) {
  const items = showAll ? ministries : ministries.slice(0, 3);
  return <div className={s.ministryJourney}>{items.map((ministry, index) => <MinistryCard key={ministry.slug} ministry={ministry} index={index} />)}</div>;
}

export function EventCard({ event }: { event: PortalEvent }) {
  return (
    <article className={s.eventCard}>
      <div className={s.eventDate}><strong>{event.day}</strong><span>{event.month}</span></div>
      <div className={s.eventInfo}><span className={s.eventCategory}>{event.category} <span aria-hidden="true">·</span> {event.time}</span><h3>{event.title}</h3><p>{event.description}</p></div>
      <Link href={event.ministry === "igreja" ? "/contato/" : "/ministerios/" + event.ministry + "/"} className={s.eventArrow} aria-label={"Conhecer " + event.category}><span aria-hidden="true">↗</span></Link>
    </article>
  );
}

export function ContactCTA({ title = "Sua história também tem lugar aqui.", text = "Quer conhecer a igreja ou encontrar um lugar para fazer parte? Comece por aqui." }: { title?: string; text?: string }) {
  return <section className={s.contactCta}><div className={s.contactCtaHalo} /><div><Eyebrow light>VOCÊ É BEM-VINDO</Eyebrow><h2>{title}</h2><p>{text}</p></div><PortalButton href="/#quem-somos" variant="gold">Quero conhecer a igreja</PortalButton></section>;
}
