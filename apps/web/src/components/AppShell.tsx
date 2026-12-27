"use client";

import { isAdminEnabled } from "../lib/admin-environment";
import { createContext, Suspense, useContext, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { AnchorHTMLAttributes, CSSProperties, KeyboardEvent as ReactKeyboardEvent, MouseEvent, ReactNode } from "react";
import {
  beginClientNavigation, finishClientNavigation, hasAppRouter, publishPerfProbe,
  pushAppRoute, shouldInterceptAppNavigation,
} from "../lib/app-navigation";
import { useAppRouterBridge } from "../lib/use-app-router-bridge";
import { useSearchParams } from "next/navigation";
import { parseMinistryRoute } from "../lib/ministry-view";
import { eventAuthHref } from "../lib/public-event-registration";
import { withBasePath } from "../lib/paths";
import { officialLogoAsset } from "../lib/brand";
import { treasurySectionFromHash, treasurySectionHref, treasurySidebarItems, type TreasurySection } from "../lib/treasury-navigation";
import {
  SESSION_UNAUTHORIZED_EVENT, apiGet, isForbidden, isUnauthorized, loadStoredToken, readValidatedSession, signOutSession, type AuthUser,
} from "../lib/api";
import { readPanel } from "../lib/panel-read";
import type { MyOrganizationAccess, SystemFunctions } from "../lib/church-organization";
import { NotificationCenter } from "./NotificationCenter";
import { AdminSessionContext } from "./AdminAccessGate";
import {
  SHELL_RAIL_STORAGE_KEY,
  accountInitials, areaAllowed, canListMinistries,
  exclusiveNavGroup, filterShellAreasByMinistries, guestShellRedirect, isGuestOnly, isMemberOnly,
  isMinistryGroupKey, isUnaffiliatedAccount, landingForRoles, navGroupForRoute,
  ministryContextHref, ministrySubmenu, parseMinistryNav, personaLabel, readRailPreference, shellAreasForRoles,
  ORGANIZATION_AREAS, PERSONA_AREAS,
  type AppNavKey, type MinistryNavItem, type MinistrySubmenuEntry, type PersonaArea,
} from "../lib/persona-navigation";
import { useActionConfirmation } from "./ui/ActionConfirmation";
import { pastoralSections, type PastoralSection } from "../lib/pastoral-navigation";
import { useDialogLifecycle } from "./ui/dialog";
import { dsGrid } from "./ui/tokens";
import s from "./app-shell.module.css";
import { UIIcon, type GlyphName } from "./ui/UIIcon";

export type { AppNavKey };
export { UIIcon };

const MOBILE_PRIMARY: readonly AppNavKey[] = ["visao", "pastoral", "secretaria", "tesouraria", "ministerios", "atmosfera", "escalas", "meu-espaco"];

const CONNECTION_SECTIONS = [
  { title: "Trilha da Conexão", id: "trilha", icon: "layers" },
  { title: "Grupos de Amizade", id: "grupos", icon: "people" },
  { title: "Pedidos de entrada", id: "pedidos", icon: "mail" },
] as const;
const EVENT_SECTIONS = [{ title: "Cadastrar evento", id: "novo-evento", icon: "plus" }] as const;

function searchable(text: string) {
  return text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("pt-BR").trim();
}

export type PersonaAccessState = {
  kind: "preview" | "pending" | "anonymous" | "held" | "ready";
  roles: string[];
  canManageConnection?: boolean;
  systemFunctions?: SystemFunctions;
  email: string;
  label: string;
};

const PersonaAccessContext = createContext<PersonaAccessState>({
  kind: "pending", roles: [], email: "", label: "",
});

export function usePersonaAccess(): PersonaAccessState {
  return useContext(PersonaAccessContext);
}

type LoadedAccess =
  | { kind: "anonymous" }
  | { kind: "held" }
  | { kind: "ready"; user: AuthUser };

function mobileItems(menu: readonly PersonaArea[], member: boolean): PersonaArea[] {
  if (member) return menu.slice(0, 4);
  const preferred = MOBILE_PRIMARY.flatMap(key => {
    const item = menu.find(entry => entry.key === key);
    return item ? [item] : [];
  });
  if (preferred.length >= 3) return preferred.slice(0, 4);
  return [...preferred, ...menu.filter(item => !preferred.includes(item))].slice(0, 3);
}

export function AppNavLink({
  href, className, children, onNavigate, ...rest
}: {
  href: string;
  className?: string;
  children: ReactNode;
  onNavigate?: () => void;
} & Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href" | "onClick">) {
  return <a {...rest} href={withBasePath(href)} className={className} data-nav="client" onClick={(event: MouseEvent<HTMLAnchorElement>) => {
    onNavigate?.();
    if (!shouldInterceptAppNavigation(href, event) || !hasAppRouter()) return;
    event.preventDefault();
    beginClientNavigation(href);
    pushAppRoute(href);
  }}>{children}</a>;
}

function SidebarGroup({ section, label, href, icon, active, current = active, compact, expanded, onToggle, onNavigate, children }: {
  section: AppNavKey;
  label: string;
  href: string;
  icon: GlyphName;
  active: boolean;
  current?: boolean;
  compact: boolean;
  expanded: boolean;
  onToggle: () => void;
  onNavigate: () => void;
  children: ReactNode;
}) {
  const id = useId();
  const submenuLabel = label === "Tesouraria" || label === "Secretaria" || label === "Pastoral" ? "Submenu da " + label : "Submenu de " + label;
  return <div data-section={section} data-open={expanded ? "true" : "false"}>
    <div className={s.groupHeading}>
      <AppNavLink href={href} className={active ? s.menuActive : s.menuItem} aria-current={current ? "page" : undefined} title={compact ? label : undefined} onNavigate={onNavigate}>
        <UIIcon name={icon} size={19} /><span className={s.menuLabel}>{label}</span>
      </AppNavLink>
      {!compact && <button className={s.groupChevron} type="button" aria-label={submenuLabel}
        aria-expanded={expanded} aria-controls={id} onClick={onToggle}><UIIcon name="chevron" size={15} /></button>}
    </div>
    <div className={s.subList} id={id} role="group" aria-label={submenuLabel} hidden={compact || !expanded}>
      {children}
    </div>
  </div>;
}

function MinistrySubmenu({ entries, active, onNavigate, search = "" }: {
  entries: MinistrySubmenuEntry[];
  search?: string;
  active?: AppNavKey | null;
  onNavigate: () => void;
}) {
  const route = parseMinistryRoute(search);
  return entries.map(entry => {
    const selectedMinistry = active === "ministerios" && Boolean(route.ministryId)
      && entry.key === `ministry:${route.ministryId}`;
    const selectedScales = Boolean(entry.scales) && (active === "atmosfera"
      || (selectedMinistry && route.tab === "escalas"));
    const selected = entry.key === "ministerios"
      ? active === "ministerios" && !route.ministryId
      : selectedMinistry && !selectedScales;
    return <div key={entry.key} role={entry.scales ? "group" : undefined} aria-label={entry.scales ? entry.label : undefined}>
      <AppNavLink href={entry.href} className={selected ? s.subSelected : s.subItem}
        aria-current={selected ? "page" : undefined} onNavigate={onNavigate}>
        <UIIcon name={entry.icon} size={16} /><span className={s.menuLabel}>{entry.label}</span>
      </AppNavLink>
      {entry.scales && <div className={s.ministrySubList}>
        <AppNavLink href={entry.scales.href} className={selectedScales ? s.subSelected : s.subItem}
          aria-current={selectedScales ? "page" : undefined} onNavigate={onNavigate}>
          <UIIcon name="calendar" size={16} /><span className={s.menuLabel}>Escalas</span>
        </AppNavLink>
      </div>}
    </div>;
  });
}

function CurrentMinistrySubmenu(props: Omit<Parameters<typeof MinistrySubmenu>[0], "search">) {
  const search = useSearchParams().toString();
  return <MinistrySubmenu {...props} search={search} />;
}

function EventLoginLink() {
  const slug = useSearchParams().get("evento");
  return <AppNavLink href={eventAuthHref("/login/", slug)}>Ir para o login</AppNavLink>;
}

function focusRailItem(current: HTMLElement, direction: 1 | -1 | "first" | "last") {
  const root = current.closest("[data-rail-keys]");
  if (!root) return;
  const items = [...root.querySelectorAll<HTMLElement>("a[href], button:not([disabled])")]
    .filter(element => element.getClientRects().length > 0);
  const index = items.indexOf(current);
  if (index < 0) return;
  const next = direction === "first" ? items[0]
    : direction === "last" ? items[items.length - 1]
      : items[index + direction];
  next?.focus();
}

export function AppShell({
  active, meta, children, viewer, secretarySection, pastoralSection,
}: {
  active?: AppNavKey | null;
  meta: string;
  children: ReactNode;
  secretarySection?: "resumo" | "pessoas" | "admissoes" | "aniversariantes" | "mapa";
  pastoralSection?: PastoralSection;
  /** Sessão já resolvida. Usada por testes e por quem já confirmou /auth/me. */
  viewer?: AuthUser;
}) {
  const personaMode = isAdminEnabled();
  const preview = !personaMode && !viewer;
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [loaded, setLoaded] = useState<LoadedAccess | null>(viewer ? { kind: "ready", user: viewer } : null);
  const [term, setTerm] = useState("");
  const [sectionId, setSectionId] = useState("");
  const [viewport, setViewport] = useState<"unknown" | "desktop" | "mobile">("unknown");
  const [collapsed, setCollapsed] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [openGroup, setOpenGroup] = useState<string | null>(() => navGroupForRoute(active));
  const [ministryOpen, setMinistryOpen] = useState(() => navGroupForRoute(active) === "ministerios");
  const [treasurySection, setTreasurySection] = useState<TreasurySection>("visao");
  const [ministries, setMinistries] = useState<MinistryNavItem[] | null>(null);
  const [ministryNote, setMinistryNote] = useState("");
  const { confirm, confirmation } = useActionConfirmation();
  const [railReady, setRailReady] = useState(false);
  const searchId = useId();
  const ministryListId = useId();
  const paletteRef = useRef<HTMLElement>(null);
  const paletteBackdropRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const deniedRef = useRef<HTMLHeadingElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const drawerCloseRef = useRef<HTMLButtonElement>(null);
  const viewportRef = useRef(viewport);
  const drawerRef = useRef(drawerOpen);
  const RouterBridge = useAppRouterBridge();
  viewportRef.current = viewport;
  drawerRef.current = drawerOpen;
  useDialogLifecycle(paletteOpen, () => setPaletteOpen(false), paletteRef);

  useEffect(() => {
    finishClientNavigation(window.location.pathname);
    publishPerfProbe();
  }, []);

  const session = useContext(AdminSessionContext);
  useEffect(() => {
    if (preview || viewer || session) return;
    let mounted = true;
    const token = loadStoredToken();
    if (!token) {
      setLoaded({ kind: "anonymous" });
      return;
    }
    const cached = readValidatedSession(token);
    if (cached && typeof cached.canManageConnection === "boolean") {
      setLoaded({ kind: "ready", user: cached });
      return;
    }
    void apiGet<AuthUser>("/auth/me", token, { fresh: true })
      .then(user => { if (mounted) setLoaded({ kind: "ready", user }); })
      .catch((error: unknown) => {
        if (!mounted) return;
        setLoaded(isUnauthorized(error) || isForbidden(error) ? { kind: "anonymous" } : { kind: "held" });
      });
    return () => { mounted = false; };
  }, [preview, viewer, session]);

  const readyUser = viewer ?? (loaded?.kind === "anonymous" ? null : session ?? (loaded?.kind === "ready" ? loaded.user : null));
  const roles = readyUser ? readyUser.grants.map(grant => grant.roleCode) : [];
  const [moduleLeaderFor, setModuleLeaderFor] = useState<string | null>(null);
  const leaderUserId = !preview && readyUser?.grants.some(grant => grant.roleCode === "LIDER_MINISTERIO") ? readyUser.userId : null;
  useEffect(() => {
    if (!leaderUserId || viewer) return;
    const token = loadStoredToken();
    if (!token) return;
    let live = true;
    void apiGet<MyOrganizationAccess>("/church-organization/me", token, { fresh: true })
      .then(result => { if (live) setModuleLeaderFor(result.modules?.length ? leaderUserId : null); })
      .catch(() => { if (live) setModuleLeaderFor(null); });
    return () => { live = false; };
  }, [leaderUserId, viewer]);

  const accessKind: PersonaAccessState["kind"] = preview
    ? "preview"
    : readyUser
      ? "ready"
      : loaded?.kind === "anonymous"
        ? "anonymous"
        : loaded?.kind === "held"
          ? "held"
          : "pending";
  const guestShell = !preview && accessKind === "ready" && isGuestOnly(roles);
  const unaffiliated = !preview && accessKind === "ready" && isUnaffiliatedAccount(roles);
  const guestRedirect = accessKind === "ready" && guestShellRedirect(roles, active);
  const unaffiliatedHome = unaffiliated && (active === "convidado" || !active);
  const memberShell = !preview && accessKind === "ready" && (isMemberOnly(roles) || guestShell);
  const functions = !preview && accessKind === "ready" ? readyUser?.systemFunctions : undefined;
  const treasury = roles.includes("TESOURARIA");
  let baseMenu = preview
    ? shellAreasForRoles(roles, true)
    : accessKind === "ready"
      ? shellAreasForRoles(roles).filter(item => item.key !== "conexao" || readyUser?.canManageConnection === true)
      : [];
  if (!preview && accessKind === "ready" && !guestShell && !unaffiliated) {
    const addArea = (area: PersonaArea | undefined) => {
      if (area && !baseMenu.some(item => item.key === area.key)) baseMenu = [...baseMenu, area];
    };
    if (readyUser?.canManageConnection) addArea(PERSONA_AREAS.find(area => area.key === "conexao"));
    if (functions) {
      if (functions.events) addArea(PERSONA_AREAS.find(area => area.key === "eventos-gestao"));
      else if (!treasury) baseMenu = baseMenu.filter(item => item.key !== "eventos-gestao");
      if (functions.service_order.read && !roles.includes("PASTOR") && !roles.includes("PLATFORM_ADMIN")) {
        addArea(ORGANIZATION_AREAS.find(area => area.key === "ordem-de-culto"));
      }
      baseMenu = baseMenu.map(item => {
        if (item.key === "eventos-gestao" && functions.labels?.events) return { ...item, label: functions.labels.events };
        if (item.key === "conexao" && functions.labels?.connection) return { ...item, label: functions.labels.connection };
        if (item.key === "ordem-de-culto" && functions.labels?.service_order) return { ...item, label: functions.labels.service_order };
        return item;
      });
    }
    if (leaderUserId && moduleLeaderFor === leaderUserId) addArea(ORGANIZATION_AREAS.find(area => area.key === "meus-modulos"));
  }
  const menu = filterShellAreasByMinistries(baseMenu, preview ? null : ministries, preview ? undefined : readyUser?.grants);
  let allowed = unaffiliatedHome || (areaAllowed(roles, active, preview) &&
    (preview || active !== "conexao" || readyUser?.canManageConnection === true));
  if (!preview && !guestShell && !unaffiliated) {
    if (active === "conexao") allowed = readyUser?.canManageConnection === true;
    if (active === "eventos-gestao" && functions) allowed = functions.events || treasury;
    if (active === "ordem-de-culto") allowed = functions ? functions.service_order.read : roles.includes("PASTOR") || roles.includes("PLATFORM_ADMIN");
  }
  const showModule = !guestRedirect && (preview || (accessKind === "ready" && allowed));
  const denied = accessKind === "ready" && !allowed && !guestRedirect;
  const query = searchable(term);
  const matches = (label: string) => searchable(label).includes(query);
  const filtered = menu.filter(item => matches(item.label + " " + item.hint));
  const phone = mobileItems(menu, memberShell);
  const phoneActive = active === "carteirinha" && phone.some(item => item.key === "secretaria") ? "secretaria" : active;
  const phoneHasActive = phoneActive != null && phone.some(item => item.key === phoneActive);
  const shownMeta = showModule ? meta : "Governança Ministerial";
  const accountEmail = readyUser?.email ?? "";
  const accountLabel = preview
    ? "Acesso local"
    : accessKind === "ready"
      ? personaLabel(roles)
      : "Sessão não confirmada";
  const accountName = preview ? "Visitante" : accessKind === "ready"
    ? (/(@example\.test$|\.demo@)/i.test(accountEmail) ? "Conta de homologação" : accountEmail)
    : accountLabel;
  const initials = accessKind === "ready" && accountEmail ? accountInitials(accountEmail) : "ID";
  const accessState: PersonaAccessState = {
    kind: accessKind,
    roles,
    canManageConnection: readyUser?.canManageConnection,
    systemFunctions: readyUser?.systemFunctions,
    email: accountEmail,
    label: accessKind === "ready" ? personaLabel(roles) : accountLabel,
  };

  const accountLink = (
    <>
      <span className={s.account} aria-hidden="true" data-initials={initials} />
      <span className={s.accountInfo} title={accountEmail || accountName}>
        <strong>{accessKind === "ready" ? "Minha conta" : accountName}</strong>
        <small>{accountLabel}</small>
      </span>
    </>
  );

  const roleKey = roles.join("|");
  useEffect(() => {
    if (active !== "tesouraria") return;
    const sync = () => setTreasurySection(treasurySectionFromHash(window.location.hash, roleKey ? roleKey.split("|") : []));
    sync();
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, [active, roleKey]);
  useEffect(() => {
    const sync = () => setSectionId(window.location.hash.slice(1));
    sync();
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, [active]);
  const treasuryChildren = menu.some(item => item.key === "tesouraria") ? treasurySidebarItems(roles) : [];
  const pastoralChildren = pastoralSections(roles);
  const showMinistries = canListMinistries(roles, preview);
  const ministryEntries = showMinistries ? ministrySubmenu(menu, ministries) : [];
  const atmosferaScales = ministryEntries.find(entry => entry.scales)?.scales;
  const showAtmosferaSearch = Boolean(atmosferaScales && matches("Atmosfera Escalas"));
  const secretaryMenu = menu.some(item => item.key === "secretaria");
  const credentialMenu = menu.find(item => item.key === "carteirinha");
  const secretaryChildren = [
    ...(preview || roles.some(role => role === "SECRETARIA" || role === "PLATFORM_ADMIN")
      ? [
        { key: "pessoas", title: "Pessoas", href: "/app/secretaria/pessoas/", icon: "people" as const },
        { key: "mapa", title: "Mapa da Membresia", href: "/app/secretaria/pessoas/mapa/", icon: "map" as const },
      ]
      : []),
    { key: "admissoes", title: "Admissões", href: "/app/secretaria/admissoes/", icon: "layers" as const },
    { key: "aniversariantes", title: "Aniversariantes", href: "/app/secretaria/aniversariantes/", icon: "birthday" as const },
    ...(credentialMenu ? [{ key: "carteirinha", title: "Carteirinhas", href: credentialMenu.href, icon: "badge" as const }] : []),
  ];
  const canCreateEvents = preview || (functions ? functions.events : roles.some(role => ["PLATFORM_ADMIN", "SECRETARIA", "PASTOR", "LIDER_MINISTERIO"].includes(role)));
  const sectionLinks = {
    conexao: CONNECTION_SECTIONS,
    "eventos-gestao": canCreateEvents ? EVENT_SECTIONS : [],
  };
  const commandSections = [
    ...menu.filter(item => item.key === "pastoral").flatMap(item => pastoralChildren.map(child => ({ ...child, area: item.label }))),
    ...(secretaryMenu ? secretaryChildren.filter(item => item.key !== "carteirinha").map(item => ({
      href: item.href, title: item.title, icon: item.icon, area: "Secretaria",
    })) : []),
    ...menu.flatMap(item => {
      const sections = item.key === "conexao" || item.key === "eventos-gestao" ? sectionLinks[item.key] : [];
      return sections.map(section => ({
        href: item.href + "#" + section.id, title: section.title, icon: section.icon, area: item.label,
      }));
    }),
  ].filter(item => matches(item.title + " " + item.area));
  const menuBlocks: Array<{ kind: "link"; item: PersonaArea } | { kind: "secretary" } | { kind: "treasury" } | { kind: "ministries" } | { kind: "divider" }> = [];
  let ministryInserted = false;
  let supportingSectionInserted = false;
  for (const item of menu) {
    if (item.key === "secretaria") {
      menuBlocks.push({ kind: "secretary" });
      continue;
    }
    if (secretaryMenu && item.key === "carteirinha") continue;
    if (item.key === "tesouraria") {
      menuBlocks.push({ kind: "treasury" });
      continue;
    }
    if (isMinistryGroupKey(item.key)) {
      if (!ministryInserted && showMinistries) {
        menuBlocks.push({ kind: "ministries" });
        ministryInserted = true;
      }
      continue;
    }
    if (!supportingSectionInserted && ["acessos", "gestao-sistema", "site"].includes(item.key)) {
      menuBlocks.push({ kind: "divider" });
      supportingSectionInserted = true;
    }
    menuBlocks.push({ kind: "link", item });
  }
  const commandTreasury = treasuryChildren.filter(item => matches(`Tesouraria financeiro ${item.label}`));
  const commandMinistries = (ministries ?? []).filter(item => matches(item.name));
  const railCollapsed = viewport === "desktop" && collapsed;
  const menuExpanded = viewport === "mobile" ? drawerOpen : viewport === "desktop" ? !collapsed : false;
  const menuButtonLabel = viewport === "mobile"
    ? (drawerOpen ? "Fechar menu" : "Abrir menu")
    : viewport === "desktop"
      ? (collapsed ? "Expandir menu" : "Recolher menu")
      : "Abrir menu";
  const shellStyle = {
    "--shell-target": dsGrid.touchTarget,
  } as CSSProperties;

  async function signOut() {
    await signOutSession().catch(() => undefined);
    window.location.assign(withBasePath("/"));
  }
  function afterNavigate() {
    setPaletteOpen(false);
    if (viewportRef.current === "mobile" && drawerRef.current) {
      setDrawerOpen(false);
      menuButtonRef.current?.focus();
    }
  }
  function toggleMenu() {
    if (viewport === "desktop") {
      setCollapsed(value => {
        const next = !value;
        if (next) {
          setMinistryOpen(false);
          setOpenGroup(null);
        }
        window.localStorage.setItem(SHELL_RAIL_STORAGE_KEY, next ? "collapsed" : "expanded");
        return next;
      });
      return;
    }
    setDrawerOpen(open => !open);
  }
  function toggleGroup(section: string) {
    const next = exclusiveNavGroup(openGroup, section);
    setOpenGroup(next);
    setMinistryOpen(next === "ministerios");
  }
  function toggleMinistries() {
    toggleGroup("ministerios");
  }
  async function askLogout() {
    const accepted = await confirm({
      title: "Sair da sua conta?",
      description: "Sua sessão será encerrada neste navegador. Entre novamente para acessar o painel.",
      action: "Sair da conta",
      cancel: "Continuar no painel",
    });
    if (accepted) await signOut();
  }
  function onRailKeyDown(event: ReactKeyboardEvent<HTMLElement>) {
    const key = event.key;
    if (key !== "ArrowDown" && key !== "ArrowUp" && key !== "Home" && key !== "End") return;
    if (!(event.target instanceof HTMLElement)) return;
    event.preventDefault();
    focusRailItem(event.target, key === "ArrowDown" ? 1 : key === "ArrowUp" ? -1 : key === "Home" ? "first" : "last");
  }
  useEffect(() => {
    const query = window.matchMedia("(max-width: 970px)");
    const apply = () => setViewport(query.matches ? "mobile" : "desktop");
    apply();
    query.addEventListener("change", apply);
    return () => query.removeEventListener("change", apply);
  }, []);
  useLayoutEffect(() => {
    const rail = readRailPreference(window.localStorage.getItem(SHELL_RAIL_STORAGE_KEY));
    setCollapsed(rail === "collapsed");
    setRailReady(true);
  }, []);
  useEffect(() => {
    const group = navGroupForRoute(active);
    setOpenGroup(group);
    setMinistryOpen(group === "ministerios");
  }, [active]);
  useEffect(() => {
    function onLost() {
      setLoaded({ kind: "anonymous" });
    }
    window.addEventListener(SESSION_UNAUTHORIZED_EVENT, onLost);
    return () => window.removeEventListener(SESSION_UNAUTHORIZED_EVENT, onLost);
  }, []);
  useEffect(() => {
    if (!showMinistries || preview || accessKind !== "ready") {
      setMinistries(null);
      setMinistryNote("");
      return;
    }
    const token = loadStoredToken();
    if (!token) {
      setMinistries(null);
      setMinistryNote("");
      return;
    }
    let cancelled = false;
    setMinistryNote("");
    void readPanel(token, "/ministries", () => apiGet<unknown>("/ministries", token))
      .then(body => {
        if (cancelled) return;
        setMinistries(parseMinistryNav(body));
        setMinistryNote("");
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setMinistries(null);
        if (isUnauthorized(error) || isForbidden(error)) {
          setMinistryNote("");
          return;
        }
        setMinistryNote("Não foi possível atualizar a lista de ministérios.");
      });
    return () => { cancelled = true; };
  }, [preview, roleKey, showMinistries, accessKind]);
  const guestDestination = guestRedirect ? landingForRoles(roles) : null;
  useEffect(() => {
    if (!guestDestination) return;
    // Hard navigation: guest must leave /app/ even if the client router is still hydrating.
    window.location.replace(withBasePath(guestDestination));
  }, [guestDestination]);
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.defaultPrevented || event.target instanceof HTMLElement && event.target.closest('dialog[open], [role="dialog"]')) return;
      if ((preview || accessKind === "ready") && (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPaletteOpen(open => !open);
      }
      if (event.key !== "Escape") return;
      if (paletteOpen) {
        setPaletteOpen(false);
        return;
      }
      if (drawerOpen) {
        setDrawerOpen(false);
        menuButtonRef.current?.focus();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [accessKind, preview, paletteOpen, drawerOpen]);
  useEffect(() => {
    if (!paletteOpen) setTerm("");
    else if (viewport === "desktop") inputRef.current?.focus();
  }, [paletteOpen, viewport]);
  useEffect(() => {
    const visualViewport = window.visualViewport;
    const backdrop = paletteBackdropRef.current;
    if (!paletteOpen || viewport !== "mobile" || !visualViewport || !backdrop) return;
    const fit = () => {
      backdrop.style.setProperty("--visible-height", `${visualViewport.height}px`);
      backdrop.style.setProperty("--visible-top", `${visualViewport.offsetTop}px`);
    };
    fit();
    visualViewport.addEventListener("resize", fit);
    visualViewport.addEventListener("scroll", fit);
    return () => {
      visualViewport.removeEventListener("resize", fit);
      visualViewport.removeEventListener("scroll", fit);
      backdrop.style.removeProperty("--visible-height");
      backdrop.style.removeProperty("--visible-top");
    };
  }, [paletteOpen, viewport]);
  useEffect(() => { if (denied) deniedRef.current?.focus(); }, [denied]);
  useEffect(() => {
    if (viewport === "mobile" && drawerOpen) drawerCloseRef.current?.focus();
  }, [drawerOpen, viewport]);

  function itemLabel(item: PersonaArea): string {
    if (!memberShell) return item.label;
    if (item.key === "carteirinha") return "Minha carteirinha";
    if (item.key === "meu-espaco") return "Minha escala";
    return item.label;
  }
  function renderLogout() {
    return (
      <button type="button" className={s.logoutTrigger} aria-haspopup="dialog" onClick={() => void askLogout()}>
        <UIIcon name="logout" size={16}/><span className={s.menuLabel}>Sair</span>
      </button>
    );
  }

  return (
    <PersonaAccessContext.Provider value={accessState}>
    <div
      className={s.frame}
      style={shellStyle}
      data-nav-state={accessKind}
      data-shell={memberShell ? "membro" : "admin"}
      data-rail={railCollapsed ? "collapsed" : "expanded"}
      data-rail-ready={railReady ? "true" : "false"}
      data-drawer={drawerOpen ? "open" : "closed"}
    >
      {RouterBridge ? <RouterBridge /> : null}
      {viewport === "mobile" && drawerOpen && (
        <button type="button" className={s.backdrop} aria-label="Fechar o menu lateral" onClick={() => { setDrawerOpen(false); menuButtonRef.current?.focus(); }} />
      )}
      <aside id="app-navigation-rail" className={s.rail} aria-label="Navegação principal" data-rail-keys="" onKeyDown={onRailKeyDown}>
        <button type="button" ref={drawerCloseRef} className={s.drawerClose} hidden={viewport !== "mobile"} onClick={() => { setDrawerOpen(false); menuButtonRef.current?.focus(); }}>
          <UIIcon name="close" size={18}/><span>Fechar</span>
        </button>
        <div className={s.railHeader}>
          <AppNavLink href={guestShell ? "/app/convidado/" : "/app/"} className={s.brand} aria-label={railCollapsed ? "ID Riacho 1" : undefined} onNavigate={afterNavigate}>
            {/* SVG oficial já é vetorial e não precisa de otimização raster. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className={s.brandEmblem} src={withBasePath(officialLogoAsset)} width={43} height={48} alt="" loading="eager" />
            <span className={s.brandText}><strong>ID Riacho 1</strong><small>Igreja de Deus</small></span>
          </AppNavLink>
          <button type="button" className={s.railCollapse} hidden={viewport !== "desktop"}
            aria-label={collapsed ? "Expandir a barra lateral" : "Recolher a barra lateral"}
            aria-expanded={!collapsed} aria-controls="app-navigation-rail" onClick={toggleMenu}
            title={collapsed ? "Expandir menu" : "Recolher menu"}>
            <UIIcon name="chevron" size={17}/>
          </button>
        </div>

        <p className={s.menuCaption}>{memberShell ? "MINHA ÁREA" : "Governança Ministerial"}</p>
        <nav className={s.menu} aria-label="Módulos" aria-busy={accessKind === "pending"}>
          {menuBlocks.map(block => {
            if (block.kind === "divider") return <span key="supporting-separator" className={s.menuDivider}>GESTÃO E CONTEÚDO</span>;
            if (block.kind === "secretary") return (
              <SidebarGroup key="secretaria" section="secretaria" label="Secretaria" href="/app/secretaria/" icon="layers"
                active={active === "secretaria" || active === "carteirinha"} current={active === "secretaria" && (!secretarySection || secretarySection === "resumo")} compact={railCollapsed} expanded={openGroup === "secretaria"} onToggle={() => toggleGroup("secretaria")} onNavigate={afterNavigate}>
                {secretaryChildren.map(item => {
                  const selected = active === "carteirinha" ? item.key === active : active === "secretaria" && item.key === secretarySection;
                  return <AppNavLink key={item.key} href={item.href} className={selected ? s.subSelected : s.subItem}
                    aria-current={selected ? "page" : undefined} onNavigate={afterNavigate}>
                    <UIIcon name={item.icon} size={16}/><span className={s.menuLabel}>{item.title}</span>
                  </AppNavLink>;
                })}
              </SidebarGroup>
            );
            if (block.kind === "treasury") return (
              <SidebarGroup key="tesouraria" section="tesouraria" label="Tesouraria" href="/app/tesouraria/" icon="wallet"
                active={active === "tesouraria"} current={false} compact={railCollapsed} expanded={openGroup === "tesouraria"} onToggle={() => toggleGroup("tesouraria")} onNavigate={afterNavigate}>
                {treasuryChildren.map(item => {
                  const selected = active === "tesouraria" && treasurySection === item.section;
                  return <a key={item.section} href={withBasePath(treasurySectionHref(item.section))}
                    className={selected ? s.subSelected : s.subItem} aria-current={selected ? "page" : undefined}
                    onClick={() => { setTreasurySection(item.section); afterNavigate(); }}>
                    <UIIcon name={item.icon} size={16}/><span className={s.menuLabel}>{item.label}</span>
                  </a>;
                })}
              </SidebarGroup>
            );
            if (block.kind === "link") {
              const item = block.item;
              if (item.key === "pastoral") return (
                <SidebarGroup key={item.key} section={item.key} label={item.label} href={item.href} icon={item.icon}
                  active={active === item.key} current={active === item.key && !pastoralSection}
                  compact={railCollapsed} expanded={openGroup === item.key} onToggle={() => toggleGroup(item.key)} onNavigate={afterNavigate}>
                  {pastoralChildren.map(child => {
                    const selected = active === item.key && pastoralSection === child.id;
                    return <AppNavLink key={child.id} href={child.href} className={selected ? s.subSelected : s.subItem}
                      aria-current={selected ? "page" : undefined} onNavigate={afterNavigate}>
                      <UIIcon name={child.icon} size={16} /><span className={s.menuLabel}>{child.title}</span>
                    </AppNavLink>;
                  })}
                </SidebarGroup>
              );
              const children = item.key === "conexao" || item.key === "eventos-gestao" ? sectionLinks[item.key] : [];
              if (children.length) return (
                <SidebarGroup key={item.key} section={item.key} label={item.label} href={item.href} icon={item.icon}
                  active={active === item.key} current={active === item.key && !children.some(child => child.id === sectionId)}
                  compact={railCollapsed} expanded={openGroup === item.key} onToggle={() => toggleGroup(item.key)} onNavigate={afterNavigate}>
                  {children.map(child => {
                    const selected = active === item.key && sectionId === child.id;
                    return <a key={child.id} href={withBasePath(item.href + "#" + child.id)}
                      className={selected ? s.subSelected : s.subItem} aria-current={selected ? "location" : undefined}
                      onClick={afterNavigate}><UIIcon name={child.icon} size={16}/><span className={s.menuLabel}>{child.title}</span></a>;
                  })}
                </SidebarGroup>
              );
              const label = itemLabel(item);
              return <AppNavLink key={item.key} data-section={item.key} href={item.href} className={active === item.key ? s.menuActive : s.menuItem} aria-current={active === item.key ? "page" : undefined} title={railCollapsed ? label : undefined} onNavigate={afterNavigate}>
                <UIIcon name={item.icon} size={19}/><span className={s.menuLabel}>{label}</span>{active === item.key && <span className={s.activeIndicator}/>}
              </AppNavLink>;
            }
            return <div key="ministerios" className={s.ministryBlock} data-section="ministerios" data-open={ministryOpen ? "true" : "false"}>
              <button type="button" className={s.ministryToggle} data-nav-group="ministerios" data-current={active != null && isMinistryGroupKey(active) ? "true" : "false"} aria-expanded={ministryOpen} aria-controls={ministryListId} title={railCollapsed ? "Ministérios" : undefined} onClick={toggleMinistries}>
                <UIIcon name="family" size={19}/><span className={s.menuLabel}>Ministérios</span><UIIcon name="chevron" size={15}/>
              </button>
              <div id={ministryListId} className={s.subList} role="group" aria-label="Ministérios autorizados" hidden={!ministryOpen}>
                <Suspense fallback={<MinistrySubmenu entries={ministryEntries} active={active} onNavigate={afterNavigate} />}>
                  <CurrentMinistrySubmenu entries={ministryEntries} active={active} onNavigate={afterNavigate} />
                </Suspense>
                {ministryNote && <p className={s.menuWait} role="status">{ministryNote}</p>}
              </div>
            </div>;
          })}
        </nav>

      </aside>

      <div className={s.mainColumn}>
        <header className={s.toolbar}>
          <div className={s.toolbarIdentity}>
            <button type="button" ref={menuButtonRef} className={s.hamburger} aria-expanded={menuExpanded} aria-controls="app-navigation-rail" aria-label={menuButtonLabel} onClick={toggleMenu}>
              <UIIcon name="menu" size={20}/>
            </button>
            {/* SVG oficial já é vetorial e não precisa de otimização raster. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className={s.smallLogo} src={withBasePath(officialLogoAsset)} width={36} height={40} alt="" loading="eager" />
            <div>
              <strong>{shownMeta}</strong>
              <span className={s.toolbarEyebrow}>{memberShell ? "Igreja de Deus · Riacho Fundo I" : "Administração · Riacho Fundo I"}</span>
              
            </div>
          </div>
          <button type="button" className={s.commandButton} onClick={() => setPaletteOpen(true)} aria-label="Buscar no painel" aria-haspopup="dialog" aria-keyshortcuts="Control+K Meta+K" disabled={menu.length === 0}>
            <UIIcon name="search" size={18}/><span>Buscar no painel</span>
          </button>
          <div className={s.toolbarRight}>
            {readyUser && <NotificationCenter key={readyUser.userId} userId={readyUser.userId}
              icon={<UIIcon name="bell" size={20} />} closeIcon={<UIIcon name="close" size={20} />}
              categoryIcons={{
                Escalas: <UIIcon name="calendar" size={18} />,
                Tesouraria: <UIIcon name="wallet" size={18} />,
                Admissões: <UIIcon name="badge" size={18} />,
                Aniversariantes: <UIIcon name="birthday" size={18} />,
                Pastoral: <UIIcon name="family" size={18} />,
                Louvor: <UIIcon name="roster" size={18} />,
                "Grupos de Amizade": <UIIcon name="people" size={18} />,
              }} />}
            {accessKind === "ready" ? (
              <AppNavLink className={`${s.profileCluster} ${s.profileLink}`} href="/app/minha-conta/">
                {accountLink}
              </AppNavLink>
            ) : accessKind !== "pending" && <span className={s.profileCluster}>{accountLink}</span>}
            {renderLogout()}
          </div>
        </header>
        <main className={s.content}>
          <div className={s.workspace}>
          {showModule && children}
          {accessKind === "pending" && <div className={s.accessLoading} role="status" aria-label="Carregando painel"><span className={s.accessSpinner} aria-hidden="true" /><span className={s.screenReaderOnly}>Carregando painel</span></div>}
          {guestRedirect && <div className={s.accessLoading} role="status" data-nav-redirect="convidado" aria-label="Abrindo área de convidado">
            <span className={s.accessSpinner} aria-hidden="true" /><span>Abrindo sua área de convidado…</span>
            <AppNavLink href="/app/convidado/">Continuar</AppNavLink>
          </div>}
          {denied && <section className={s.denied} role="alert" data-nav-denied={active ?? "rota"}>
            <h1 tabIndex={-1} ref={deniedRef}>Seu perfil não tem acesso a esta página</h1>
            <AppNavLink href={landingForRoles(roles)}>Voltar ao início</AppNavLink>
          </section>}
          {accessKind === "anonymous" && <div className={s.holdNote}><p>Entre na sua conta para acessar o painel.</p>
            {active === "eventos-membro"
              ? <Suspense fallback={<AppNavLink href="/login/">Ir para o login</AppNavLink>}><EventLoginLink /></Suspense>
              : <AppNavLink href="/login/">Ir para o login</AppNavLink>}</div>}
          {accessKind === "held" && <p className={s.holdNote} role="alert">Não foi possível verificar seu acesso. Atualize a página para tentar de novo.</p>}
          </div>
        </main>
      </div>

      {menu.length > 0 && <nav className={s.mobileNav} data-member={memberShell || undefined} aria-label="Navegação principal no celular">
        {phone.map(item => <AppNavLink key={item.key} data-section={item.key} href={item.href} className={phoneActive === item.key ? s.mobileActive : s.mobileItem} aria-current={active === item.key ? "page" : undefined} onNavigate={afterNavigate}>
          <UIIcon name={item.icon} size={20}/><span>{memberShell && item.key === "meu-espaco" ? "Escala" : memberShell && item.key === "carteirinha" ? "Carteira" : item.short}</span>
        </AppNavLink>)}
        <button type="button" className={active && !phoneHasActive ? s.mobileActive : s.mobileItem}
          aria-label="Mais módulos e páginas" aria-haspopup="dialog" aria-expanded={paletteOpen}
          onClick={() => setPaletteOpen(true)}>
          <UIIcon name={memberShell ? "menu" : "more"} size={20}/><span>Mais</span>
        </button>
      </nav>}

      {confirmation}

      {paletteOpen && <div ref={paletteBackdropRef} className={s.modalBackdrop} onMouseDown={event => { if (event.target === event.currentTarget) setPaletteOpen(false); }}>
        <section ref={paletteRef} tabIndex={-1} className={s.commandModal} role="dialog" aria-modal="true" aria-label={viewport === "mobile" ? "Mais áreas do painel" : "Buscar no painel"}>
          <header className={s.commandHeader}>
            <h2>{viewport === "mobile" ? "Mais áreas do painel" : "Buscar no painel"}</h2>
            <button type="button" aria-label="Fechar busca" onClick={() => setPaletteOpen(false)}><UIIcon name="close" size={21} /></button>
          </header>
          <label className={s.commandSearch}>
            <UIIcon name="search" size={20} />
            <input ref={inputRef} id={searchId} type="search" value={term} onChange={event => setTerm(event.target.value)}
              placeholder="Buscar página ou ministério" aria-label="Buscar página ou ministério" autoComplete="off" />
          </label>
          <div className={s.commandList}>
            {filtered.filter(item => item.key !== "atmosfera" || !atmosferaScales).map(item => <AppNavLink key={item.key} href={item.href} onNavigate={afterNavigate}><span className={s.commandListIcon}><UIIcon name={item.icon}/></span><span><strong>{item.label}</strong><small>{item.hint}</small></span><UIIcon name="arrow" size={16}/></AppNavLink>)}
            {commandSections.map(item => <AppNavLink key={item.href} href={item.href} onNavigate={afterNavigate}>
              <span className={s.commandListIcon}><UIIcon name={item.icon} /></span>
              <span><strong>{item.title}</strong><small>{item.area}</small></span><UIIcon name="arrow" size={16} />
            </AppNavLink>)}
            {commandTreasury.map(item =>
              <a key={`financeiro-${item.section}`} href={withBasePath(treasurySectionHref(item.section))}
                onClick={afterNavigate}>
                <span className={s.commandListIcon}><UIIcon name={item.icon}/></span>
                <span><strong>Tesouraria · {item.label}</strong><small>Área financeira da congregação</small></span>
                <UIIcon name="arrow" size={16}/>
              </a>
            )}
            {showMinistries && commandMinistries.map(item => <AppNavLink key={item.id} href={ministryContextHref(item)} onNavigate={afterNavigate}><span className={s.commandListIcon}><UIIcon name="family"/></span><span><strong>{item.name}</strong></span><UIIcon name="arrow" size={16}/></AppNavLink>)}
            {showAtmosferaSearch && atmosferaScales && <AppNavLink href={atmosferaScales.href} onNavigate={afterNavigate}><span className={s.commandListIcon}><UIIcon name="calendar"/></span><span><strong>Atmosfera · Escalas</strong></span><UIIcon name="arrow" size={16}/></AppNavLink>}
            {!showAtmosferaSearch && filtered.length === 0 && commandSections.length === 0 && commandTreasury.length === 0 && commandMinistries.length === 0 && <p className={s.commandEmpty}>Nenhuma página encontrada. Tente outro termo.</p>}
          </div>
        </section>
      </div>}
    </div>
    </PersonaAccessContext.Provider>
  );
}
