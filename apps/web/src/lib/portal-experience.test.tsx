import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { nextPublicService } from "./public-service-schedule";
import { defaultSiteLayout } from "./site-layout";
import { PortalMissionText } from "../components/PortalMissionText";
import { heroServiceCue } from "../components/PortalCinematicHero";
import { PortalJourney } from "../components/PortalJourney";
import { MinisterioEmFoco } from "../components/MinisterioEmFoco";
import { FirstVisitFeature, VisitQuestions } from "../components/FirstVisit";
import { ministries } from "./portal-content";
import { MobilePortalMenu } from "../components/MobilePortalMenu";
import { PortalCinematicHero } from "../components/PortalCinematicHero";
import { PortalButton } from "../components/PortalButton";
import { PortalDesktopNavigation } from "../components/PortalDesktopNavigation";
import { PortalHeader, PortalFooter, PublicPage } from "../components/PublicPortal";
import { PortalFaithGallery } from "../components/PortalFaithGallery";

describe("portal v3+ — camadas de experiência", () => {
  it("usa a frase como título da capa e abre o Waze em outra aba", () => {
    const html = renderToStaticMarkup(<PortalCinematicHero />);
    const heading = html.match(/<h1[^>]*>(.*?)<\/h1>/)?.[1] ?? "";
    expect(heading.replace(/<[^>]*>/g, "")).toBe("Uma igreja para Deus, para as famílias, enviada ao mundo.");
    expect(heading).toContain("/images/rf1-missao-vetorial.svg");
    expect(heading).toContain('width="12060"');
    expect(heading).toContain('height="3740"');
    expect(heading).not.toContain("riacho-capa.woff");
    expect(heading).not.toMatch(/>Uma igreja <\/span>/);
    expect(html).not.toContain("Brasília, DF");
    expect(html).not.toContain("Quero conhecer");
    expect(html).not.toContain("Criar conta");
    expect(html).not.toContain("Assistir ao culto ao vivo");
    expect(html).toContain("Como chegar");
    expect(html).toContain("Toda quinta-feira");
    expect(html).toContain("Todo domingo");
    expect(html).toContain("Culto da Família");
    expect(html).toContain('dateTime="20:00"');
    expect(html).toContain(">20h<");
    expect(html).toContain('dateTime="10:00"');
    expect(html).toContain(">10h<");
    expect(html).toContain('dateTime="19:00"');
    expect(html).toContain(">19h<");
    expect(html).toContain("> e <");
    expect(html).toContain('href="/#agenda"');
    expect(html).toContain('href="/#grupos-de-amizade"');
    expect(html).toContain("Encontre seu grupo");
    expect(html.match(/<a /g)).toHaveLength(3);
    expect(html).toContain("https://www.waze.com/");
    expect(html).toContain('target="_blank" rel="noopener noreferrer"');
    expect(html).not.toContain('aria-label="Explorar os cinco ministérios"');
    expect(html).not.toContain('href="/ministerios');
    expect(html).not.toContain("Culto de Celebração");
  });

  it("calcula o próximo culto no horário de Brasília", () => {
    expect(nextPublicService(new Date("2026-11-15T12:59:00Z")).label).toBe("10h");
    expect(nextPublicService(new Date("2026-11-15T13:00:00Z")).label).toBe("19h");
    expect(nextPublicService(new Date("2026-11-15T22:01:00Z")).name).toBe("Culto da Família");
    expect(nextPublicService(new Date("2026-11-19T22:59:00Z")).label).toBe("20h");
    expect(nextPublicService(new Date("2026-11-19T23:00:00Z")).label).toBe("10h");
  });

  it("preserva o próximo culto na faixa por semântica, fora da fotografia", () => {
    expect(heroServiceCue(nextPublicService(new Date("2026-11-15T12:59:00Z")), false)).toEqual({ family: false, sundayClock: "10:00" });
    expect(heroServiceCue(nextPublicService(new Date("2026-11-15T13:00:00Z")), false)).toEqual({ family: false, sundayClock: "19:00" });
    expect(heroServiceCue(nextPublicService(new Date("2026-11-19T22:59:00Z")), false)).toEqual({ family: true, sundayClock: null });
    expect(heroServiceCue(nextPublicService(new Date("2026-11-19T22:59:00Z")), true)).toEqual({ family: false, sundayClock: null });
    const hero = readFileSync(join(__dirname, "../components/PortalCinematicHero.tsx"), "utf8");
    expect(hero).toContain('aria-current={cue.family ? "date" : undefined}');
    expect(hero).toContain('aria-current={active ? "date" : undefined}');
    const photo = hero.slice(0, hero.indexOf("visitBar"));
    expect(photo).not.toContain("Próximo culto");
    expect(hero.slice(hero.indexOf("visitBar"))).toContain("Próximo culto: ");
  });

  it("mantém a arte vetorial aprovada, com I e Í em glifos separados", () => {
    const svg = readFileSync(join(__dirname, "../../public/images/rf1-missao-vetorial.svg"), "utf8");
    expect(svg).toContain('viewBox="-35 45 12060 3740"');
    expect(svg.match(/<path /g)).toHaveLength(48);
    const accented = svg.match(/-868/g) ?? [];
    expect(accented).toHaveLength(1);
    const plainI = 'M0 -694H359V-629H213V-65H359V0H0V-65H144V-629H0V-694Z';
    const paths = [...svg.matchAll(/d="([^"]+)"/g)].map(match => match[1]);
    expect(paths.filter(path => path === plainI)).toHaveLength(3);
    expect(paths.filter(path => path.startsWith(plainI + "M136 -762"))).toHaveLength(1);
    const custom = renderToStaticMarkup(<PortalMissionText text="Versão publicada 5a13" />);
    expect(custom).toBe("Versão publicada 5a13");
    const art = renderToStaticMarkup(<PortalMissionText text={defaultSiteLayout.hero.description} />);
    expect(art).toContain("rf1-missao-vetorial.svg");
    expect(art).toContain(defaultSiteLayout.hero.description);
    expect(art).not.toContain("riacho-capa.woff");
  });

  it("exibe as oito fotos novas com descrições acessíveis", () => {
    const html = renderToStaticMarkup(<PortalFaithGallery />);
    expect(html).toContain("em fotos");
    expect(html).toContain('id="galeria"');
    expect(html.match(/<img /g)).toHaveLength(8);
    for (const image of ["palavra", "adoracao", "guitarra", "intercessao", "templo", "expressao", "louvor", "ceia"]) expect(html).toContain("/images/riacho/" + image + ".webp");
    expect(html).toContain('alt="Bandejas com os elementos da Santa Ceia."');
    expect(html).not.toContain("evento confirmado em 2026");
  });

  it("usa design system compartilhado em botões e navegação desktop", () => {
    const html = renderToStaticMarkup(<PortalButton href="/visita/" variant="gold" icon="calendar">Planejar visita</PortalButton>);
    const desktop = renderToStaticMarkup(<PortalDesktopNavigation />);
    expect(html).toContain("Planejar visita");
    expect(html).toContain('href="/visita"');
    expect(desktop).toContain('aria-label="Navegação do site público"');
    expect(desktop).toContain("Quem somos");
    expect(desktop).toContain("Início");
    expect(desktop).toContain("Agenda");
    expect(desktop).not.toContain("Ministérios");
    expect(desktop).not.toContain("Novidades");
  });

  it("mostra apenas Login no cabeçalho, sem chamadas comerciais e sem ministérios públicos", () => {
    const header = renderToStaticMarkup(<PortalHeader />);
    const mobile = renderToStaticMarkup(<MobilePortalMenu links={[]} />);
    const footer = renderToStaticMarkup(<PortalFooter />);
    const loginPos = header.indexOf(">Login</a>");
    const ctaPos = header.indexOf("Participe conosco");
    expect(loginPos).toBeGreaterThan(-1);
    expect(ctaPos).toBe(-1);
    expect(header).not.toContain("/ministerios");
    expect(header).not.toContain("Primeira visita");
    expect(header).toContain('href="/login');
    expect(header.match(/>Login<\/a>/g)).toHaveLength(1);
    expect(mobile).not.toContain("Login");
    expect(mobile).not.toContain("Ministérios");
    expect(footer).toContain(">Login</a>");
  });

  it("mantém o acesso ao conteúdo sem inserir controles flutuantes", () => {
    const html = renderToStaticMarkup(<PublicPage><main id="conteudo">Portal</main></PublicPage>);
    expect(html).toContain('href="#conteudo"');
    expect(html).not.toContain("Voltar ao início da página");
    expect(html).toContain('href="/#videos"');
    expect(html).not.toContain('data-overlay');
    const home = renderToStaticMarkup(<PublicPage home><main id="conteudo">Portal</main></PublicPage>);
    expect(home).toContain('href="#videos"');
    expect(home).not.toContain('href="/#videos"');
    expect(home).not.toContain('data-overlay');
  });

  it("preserva a navegação mobile acessível e permite fechamento ao navegar", () => {
    const html = renderToStaticMarkup(<MobilePortalMenu links={[{ href: "/#inicio", label: "Início" },{ href: "/#quem-somos", label: "Quem somos" },{ href: "/#agenda", label: "Agenda" }]} />);
    expect(html).toContain('aria-label="Navegação do site público no celular"');
    expect(html).toContain('href="/#quem-somos"');
    expect(html).toContain('href="/#agenda"');
    expect(html).not.toContain('href="/a-igreja');
    expect(html).toContain("Quem somos");
    expect(html).toContain("Agenda");
    expect(html).not.toContain("Login");
    expect(html).not.toContain("Primeira visita");
    expect(html).toContain("Abrir menu");
  });

  it("navega entre seções públicas por âncoras reais", () => {
    const html = renderToStaticMarkup(<PortalJourney />);
    for (const id of ["inicio", "quem-somos", "ministries-title", "atmosfera", "primeira-visita"]) {
      expect(html).toContain(`href="#${id}"`);
    }
    expect(html).toContain('aria-current="location"');
  });

  it("oferece orientação real de primeira visita sem inventar horários", () => {
    const feature = renderToStaticMarkup(<FirstVisitFeature />);
    const questions = renderToStaticMarkup(<VisitQuestions />);
    expect(feature).toContain('id="primeira-visita"');
    expect(feature).toContain("Planejar minha primeira visita");
    expect(feature).toContain("adoracao-oficial.jpg");
    expect(questions.match(/<details/g)).toHaveLength(4);
    expect(questions).toContain("perfil oficial");
    expect(questions).not.toContain("20h");
  });

  it("mostra os cinco ministérios com abas acessíveis", () => {
    const html = renderToStaticMarkup(<MinisterioEmFoco />);
    expect(html).toContain('role="tablist"');
    expect(html).toContain('role="tabpanel"');
    expect(html.match(/role="tab"/g)).toHaveLength(5);
    expect(html.match(/aria-selected="true"/g)).toHaveLength(1);
    for (const item of ministries) {
      expect(html).toContain(item.name);
      expect(html).toContain(`ministry-tab-${ministries.indexOf(item)}`);
    }
    expect(html).toContain("IMAGEM ILUSTRATIVA");
  });
});
