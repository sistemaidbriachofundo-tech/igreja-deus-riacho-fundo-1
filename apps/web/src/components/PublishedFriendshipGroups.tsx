"use client";

import Link from "next/link";
import { useState } from "react";
import {
  administrativeRegionPoint, locateAdministrativeRegion, safeGroupId,
} from "@idbrf/shared";
import { FriendshipGroupMap } from "./FriendshipGroupMap";
import type { FriendshipRegion } from "../lib/friendship-map";
import { botanicalPalette, publicGroupDeck } from "../lib/rf1-layout";
import { usePublishedResource } from "../lib/use-published-resource";
import s from "./friendship-atlas.module.css";

export type PublishedGroup = {
  id: string;
  name: string;
  schedule: string;
  region: FriendshipRegion | null;
  regionName: string | null;
  approximate: string | null;
  contact: string | null;
  photo?: string;
};

type View =
  | { status: "loading" }
  | { status: "unavailable" }
  | { status: "ready"; groups: PublishedGroup[] };

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function readRegion(value: unknown): FriendshipRegion | null {
  const row = record(value);
  if (!row || typeof row.id !== "number" || typeof row.name !== "string") return null;
  if (typeof row.latitude !== "number" || typeof row.longitude !== "number") return null;
  if (!Number.isFinite(row.latitude) || !Number.isFinite(row.longitude)) return null;
  return { id: row.id, name: row.name, latitude: row.latitude, longitude: row.longitude };
}

/** Aceita o payload atual e o legado cru. Grupo sem telefone permanece. Endereço e telefone não entram na lista. */
export function parsePublishedGroups(value: unknown): PublishedGroup[] | null {
  const rows = record(value)?.groups;
  if (!Array.isArray(rows)) return null;
  return rows.flatMap(row => {
    const data = record(row);
    const id = typeof data?.id === "string" ? data.id.trim() : "";
    const name = typeof data?.name === "string" ? data.name.trim() : "";
    if (!id || !name || data?.publicListed === false) return [];
    const region = readRegion(data?.meetingRegion)
      ?? administrativeRegionPoint(locateAdministrativeRegion(typeof data?.meetingAddress === "string" ? data.meetingAddress : null));
    const photo = typeof data?.photoUrl === "string" && /^https:\/\//i.test(data.photoUrl) ? data.photoUrl : undefined;
    const schedule = typeof data?.meetsAtHint === "string" ? data.meetsAtHint.trim() : "";
    const approximate = typeof data?.approximateLabel === "string" && data.approximateLabel.startsWith("Ponto aproximado")
      ? data.approximateLabel
      : region ? `Ponto aproximado · ${region.name}` : null;
    return [{
      id, name, schedule, region, regionName: region?.name ?? null, approximate, contact: null, photo,
    }];
  });
}

export function filterPublishedGroups(groups: readonly PublishedGroup[], region: string, schedule: string) {
  return groups.filter(group => (!region || group.regionName === region) && (!schedule || group.schedule === schedule));
}

function unique(values: Array<string | null | undefined>) {
  return [...new Set(values.filter((value): value is string => Boolean(value)))];
}

export function FriendshipGroupsView({ view }: { view: View }) {
  const [query, setQuery] = useState("");
  const [region, setRegion] = useState("");
  const [schedule, setSchedule] = useState("");
  const [index, setIndex] = useState(0);
  const groups = view.status === "ready" ? view.groups : [];
  const deck = publicGroupDeck(groups, { query, region, schedule });
  const cardIndex = deck.length === 0 ? 0 : ((index % deck.length) + deck.length) % deck.length;
  const card = deck[cardIndex];
  const regions = unique(groups.map(group => group.regionName));
  const schedules = unique(groups.map(group => group.schedule));
  function clearFilters() {
    setQuery("");
    setRegion("");
    setSchedule("");
    setIndex(0);
  }
  return <section className={s.section} id="grupos-de-amizade" aria-labelledby="friendship-groups" data-friendship-state={view.status}>
    <header className={s.header}>
      <h2 id="friendship-groups" tabIndex={-1}>Grupos de Amizade</h2>
      <p>Encontros abertos da igreja. O mapa marca a região aproximada, nunca a casa de alguém.</p>
    </header>
    {view.status === "loading" && <p className={s.empty} role="status">Carregando grupos de amizade…</p>}
    {view.status === "unavailable" && <p className={s.empty} role="alert">Não foi possível carregar os grupos publicados agora. Tente de novo em instantes.</p>}
    {view.status === "ready" && groups.length === 0 && (
      <p className={s.empty} role="status">
        Nenhum grupo publicado no momento. No culto, a recepção pode indicar um grupo perto de você.
      </p>
    )}
    {view.status === "ready" && groups.length > 0 ? <>
      <div className={s.toolbar}>
        <label>Busca
          <input value={query} aria-label="Buscar grupo" placeholder="Nome, região ou horário" onChange={event => { setQuery(event.target.value); setIndex(0); }} />
        </label>
        <button type="button" onClick={clearFilters}>Ver todos</button>
      </div>
      <details className={s.filters}>
        <summary>Filtros por região e dia</summary>
        <div>
          <label>Região
            <select value={region} aria-label="Filtrar por região" onChange={event => { setRegion(event.target.value); setIndex(0); }}>
              <option value="">Todas as regiões</option>
              {regions.map(item => <option key={item} value={item}>{item}</option>)}
            </select>
          </label>
          <label>Dia e horário
            <select value={schedule} aria-label="Filtrar por horário" onChange={event => { setSchedule(event.target.value); setIndex(0); }}>
              <option value="">Todos os horários</option>
              {schedules.map(item => <option key={item} value={item}>{item}</option>)}
            </select>
          </label>
        </div>
      </details>
      <div className={s.atlas}>
        <FriendshipGroupMap
          selectedRegion={region}
          onSelectRegion={name => { setRegion(current => current === name ? "" : name); setIndex(0); }}
          groups={deck.flatMap(group => group.region ? [{ id: group.id, name: group.name, region: group.region }] : [])}
        />
        {deck.length === 0 ? <p className={s.empty}>Nenhum grupo neste filtro. <button type="button" onClick={clearFilters}>Limpar filtro</button></p> : card && <GroupCard group={card} index={cardIndex} total={deck.length} onStep={step => setIndex(cardIndex + step)} />}
      </div>
      <div className={s.index} role="list" aria-label="Grupos neste recorte">
        {deck.map((group, itemIndex) => <button key={group.id} type="button" role="listitem" aria-current={itemIndex === cardIndex ? "true" : undefined} onClick={() => setIndex(itemIndex)}>
          {group.name}{group.regionName ? "" : " · sem região no mapa"}
        </button>)}
      </div>
    </> : null}
  </section>;
}

function GroupCard({ group, index, total, onStep }: { group: PublishedGroup; index: number; total: number; onStep: (step: number) => void }) {
  const groupId = safeGroupId(group.id);
  const palette = botanicalPalette(index);
  return <article className={s.ficha} id={groupId ? `grupo-${groupId}` : undefined} style={palette} data-group-ficha={group.id} aria-live="polite">
    {group.photo ? (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={group.photo} alt="" />
    ) : <Ornament />}
    <p className={s.kicker}>{index + 1} de {total}</p>
    <h3 className={s.fichaTitle}>{group.name}</h3>
    <p>{group.schedule || "Horário a combinar com a liderança"}</p>
    {group.approximate && <p>{group.approximate}</p>}
    {!group.regionName && <p>Este grupo não tem região no mapa e continua na lista.</p>}
    <div className={s.nav}>
      <button type="button" aria-label="Grupo anterior" onClick={() => onStep(-1)}>Anterior</button>
      <button type="button" aria-label="Próximo grupo" onClick={() => onStep(1)}>Próximo</button>
    </div>
    {groupId && <Link className={s.cta} href={`/login/?grupo=${encodeURIComponent(groupId)}`}>Pedir para participar</Link>}
  </article>;
}

function Ornament() {
  return <svg className={s.ornament} viewBox="0 0 80 48" aria-hidden="true">
    <path d="M8 36c10-18 18-22 32-22s22 4 32 22" fill="none" stroke="currentColor" strokeWidth="1.4" />
    <path d="M28 28c4-8 8-12 12-12s8 4 12 12" fill="none" stroke="currentColor" strokeWidth="1.4" />
  </svg>;
}

export function PublishedFriendshipGroups() {
  const state = usePublishedResource("/public/groups", parsePublishedGroups);
  const view: View = state.status === "ready"
    ? { status: "ready", groups: state.data }
    : { status: state.status };
  return <FriendshipGroupsView view={view} />;
}
