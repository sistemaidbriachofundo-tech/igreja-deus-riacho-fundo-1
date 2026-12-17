"use client";

import type { MembershipMapPayload, MembershipMapStatus } from "@idbrf/shared";
import dynamic from "next/dynamic";
import { useCallback, useContext, useEffect, useState } from "react";
import { apiGet, isForbidden, loadStoredToken } from "../../lib/api";
import { AdminSessionContext } from "../AdminAccessGate";
import { AppNavLink, AppShell, UIIcon } from "../AppShell";
import { PageHeader } from "../ui/PageHeader";
import s from "./membership-map.module.css";

const demoEnabled = process.env.NEXT_PUBLIC_MEMBERSHIP_MAP_DEMO === "1";
const mapRoles = ["SECRETARIA", "PASTOR", "PLATFORM_ADMIN"];
const labels = { ACTIVE: "Membros ativos", PENDING_ADMISSION: "Em admissão", INACTIVE: "Membros inativos" } as const;
const format = new Intl.NumberFormat("pt-BR");
const REGION_PAGE_SIZE = 6;
const MapCanvas = dynamic(() => import("./MembershipMapCanvas").then(mod => mod.MembershipMapCanvas), {
  ssr: false,
  loading: () => <div className={s.placeholder} role="status">Carregando mapa…</div>,
});

type MapLoad =
  | { kind: "loading" }
  | { kind: "ready"; data: MembershipMapPayload }
  | { kind: "denied" }
  | { kind: "error" };

export function MembershipMap({ pastoralView = false }: { pastoralView?: boolean }) {
  const session = useContext(AdminSessionContext);
  const grants = session?.grants ?? [];
  const allowed = grants.some(grant => mapRoles.includes(grant.roleCode));
  const pastoral = pastoralView || (allowed && !grants.some(grant => ["SECRETARIA", "PLATFORM_ADMIN"].includes(grant.roleCode)));

  return <AppShell active={pastoral ? "pastoral" : "secretaria"} meta="Mapa da Membresia"
    secretarySection={pastoral ? undefined : "mapa"} pastoralSection={pastoral ? "mapa" : undefined}>
    <div className={s.page} data-membership-map>
      <PageHeader appearance="workspace" heading="h1" title="Mapa da Membresia"
        description="Distribuição por região administrativa. Ao abrir a região, a lista mostra nome e endereço do cadastro."
        actions={allowed && !pastoral ? <AppNavLink className={s.peopleLink} href="/app/secretaria/pessoas/">
          <UIIcon name="people" size={16} /> Pessoas
        </AppNavLink> : undefined} />
      {allowed ? <MapWorkspace /> : <p role="alert">Seu perfil não tem acesso ao Mapa da Membresia.</p>}
    </div>
  </AppShell>;
}

function MapWorkspace() {
  const [status, setStatus] = useState<MembershipMapStatus>("ACTIVE");
  const [source, setSource] = useState<"demo" | "registry">("registry");
  const [attempt, setAttempt] = useState(0);
  const [load, setLoad] = useState<MapLoad>({ kind: "loading" });

  useEffect(() => {
    let current = true;
    const token = loadStoredToken();
    if (!token) {
      setLoad({ kind: "denied" });
      return;
    }
    // Both modes are inside the authenticated app. The example has no identifiable data.
    const request = source === "demo"
      ? import("./membership-map-demo").then(fixture => fixture.demoMembershipMap)
      : apiGet<MembershipMapPayload>("/reports/membership-map", token);
    void request.then(data => {
      if (current) setLoad({ kind: "ready", data });
    }).catch((error: unknown) => {
      if (current) setLoad({ kind: isForbidden(error) ? "denied" : "error" });
    });
    return () => { current = false; };
  }, [source, attempt]);

  function changeSource(next: "demo" | "registry") {
    setLoad({ kind: "loading" });
    setSource(next);
    setSelectedRegionId(null);
    setRegionPage(0);
  }

  const [selectedRegionId, setSelectedRegionId] = useState<number | null>(null);
  const [regionPage, setRegionPage] = useState(0);
  const group = load.kind === "ready" ? load.data[status] : undefined;
  const plotted = group?.regions.reduce((total, region) => total + region.count, 0);

  const pageCount = Math.max(1, Math.ceil((group?.regions.length ?? 0) / REGION_PAGE_SIZE));
  const currentPage = Math.min(regionPage, pageCount - 1);
  const start = currentPage * REGION_PAGE_SIZE;
  const pageRegions = group?.regions.slice(start, start + REGION_PAGE_SIZE) ?? [];
  const selectRegion = useCallback((id: number | null) => {
    setSelectedRegionId(id);
    if (id === null || !group) return;
    const index = group.regions.findIndex(region => region.id === id);
    if (index >= 0) setRegionPage(Math.floor(index / REGION_PAGE_SIZE));
  }, [group]);

  return <>
    <div className={s.toolbar}>
      <label>Situação <select value={status} onChange={event => { setStatus(event.target.value as MembershipMapStatus); setSelectedRegionId(null); setRegionPage(0); }}>
        <option value="ACTIVE">Membros ativos</option>
        <option value="PENDING_ADMISSION">Em admissão</option>
        <option value="INACTIVE">Membros inativos</option>
      </select></label>
      {demoEnabled && <label>Origem <select value={source} onChange={event => changeSource(event.target.value as typeof source)}>
        <option value="demo">Dados fictícios</option>
        <option value="registry">Cadastros do DEV</option>
      </select></label>}
      {source === "demo" && <p className={s.notice} role="status">Exemplo sintético. Os pontos são centros oficiais de região, não o cadastro e não são casas.</p>}
      {group && <div className={s.coverage} aria-live="polite" data-map-precision="administrative-region">
        <span><strong>{format.format(group.located)}</strong> pessoas com região reconhecida</span>
        <span><strong>{format.format(plotted ?? 0)}</strong> no mapa por região</span>
        <span><strong>{format.format(group.unlocated)}</strong> sem região reconhecida</span>
        {group.regions.length === 0 && group.unlocated > 0 && <p>Nenhuma região administrativa foi reconhecida no texto do endereço. O mapa não geocodifica casa nem inventa coordenada. Região e geocódigo são contagens diferentes.</p>}
        {group.grouped > 0 && <span><strong>{format.format(group.grouped)}</strong> em regiões agrupadas</span>}
      </div>}
    </div>
    {load.kind === "ready" && <details className={s.geocode} data-geocode-provider={load.data.geocoding.provider} data-geocode-runtime={load.data.geocoding.runtime}><summary>Privacidade e precisão do mapa</summary><div className={s.geoDetails}>
      <span><strong>{format.format(load.data.geocoding.realGeocoded)}</strong> geocódigos reais</span>
      <span><strong>{format.format(load.data.geocoding.fixtureRecognized)}</strong> fixtures reconhecidas, sem coordenada</span>
      <span><strong>{format.format(load.data.geocoding.registryHeld)}</strong> endereços de cadastro retidos neste servidor</span>
      <p>{load.data.geocoding.realBlockReason} Os marcadores representam o total por região, não pessoas que vivem na mesma casa.</p>
    </div></details>}
    {load.kind === "loading" && <div className={s.placeholder} role="status">Carregando mapa…</div>}
    {load.kind === "denied" && <p role="alert">Seu perfil não tem acesso ao Mapa da Membresia.</p>}
    {load.kind === "error" && <div role="alert" className={s.notice}>
      Não conseguimos consultar a distribuição por região.
      <button type="button" onClick={() => { setLoad({ kind: "loading" }); setAttempt(value => value + 1); }}>Tentar novamente</button>
    </div>}
    {group && <div className={s.atlas}>
      <div className={s.mapColumn}><MapCanvas regions={group.regions} statusLabel={labels[status].toLocaleLowerCase("pt-BR")} selectedRegionId={selectedRegionId} onRegionSelect={selectRegion} /></div>
      <aside className={s.regionPanel} aria-label="Contagens por região" data-region-panel>
        <h2>Distribuição por região</h2><p>Selecione uma região para localizá-la no mapa. Cada marcador reúne pessoas da mesma região.</p>
        {load.kind === "ready" && <p><strong>{format.format(load.data.PENDING_ADMISSION.located + load.data.PENDING_ADMISSION.unlocated)}</strong> em admissão</p>}
        {group.regions.length === 0 ? <p>Nenhuma região reconhecida neste filtro.</p> : <ul>
          {pageRegions.map(region => <li key={region.id}><button type="button" className={s.regionSelect} aria-pressed={selectedRegionId===region.id} onClick={()=>setSelectedRegionId(current=>current===region.id?null:region.id)}><span>{region.name}</span><strong>{format.format(region.count)}</strong></button></li>)}
        </ul>}
        {group.regions.length > 0 && <nav className={s.regionPagination} aria-label="Páginas de regiões">
          <span role="status" aria-live="polite">{start + 1}–{Math.min(start + REGION_PAGE_SIZE, group.regions.length)} de {group.regions.length} regiões</span>
          <div><button type="button" disabled={currentPage === 0} onClick={() => setRegionPage(currentPage - 1)} aria-label="Página anterior de regiões">‹</button>
          <span aria-label="Página atual">{currentPage + 1}/{pageCount}</span>
          <button type="button" disabled={currentPage + 1 >= pageCount} onClick={() => setRegionPage(currentPage + 1)} aria-label="Próxima página de regiões">›</button></div>
        </nav>}
        {group.unlocated > 0 && <p>{format.format(group.unlocated)} sem região reconhecida.</p>}
        {selectedRegionId !== null && (() => {
          const region = group.regions.find(item => item.id === selectedRegionId);
          if (!region) return null;
          return <div className={s.residentList} data-region-residents>
            <h3>{region.name}</h3>
            <p>Nome e endereço cadastrados nesta região. O ponto no mapa continua sendo o centro da região.</p>
            {(region.residents?.length ?? 0) === 0 ? <p>Nenhum endereço individual neste filtro.</p> : <ul>
              {region.residents?.map(person => <li key={person.personId}>
                <AppNavLink href={"/app/secretaria/pessoas/?pessoa=" + encodeURIComponent(person.personId)}>
                  <strong>{person.displayName}</strong>
                </AppNavLink>
                <span>{person.address?.trim() || "Endereço não informado"}</span>
              </li>)}
            </ul>}
          </div>;
        })()}
      </aside>
    </div>}
  </>;
}
