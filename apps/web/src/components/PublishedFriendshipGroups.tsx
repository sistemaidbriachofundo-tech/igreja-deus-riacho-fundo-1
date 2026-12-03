"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import {
  administrativeRegionPoint, authorizedWhatsAppContact, locateAdministrativeRegion, safeGroupId,
} from "@idbrf/shared";
import { FriendshipGroupMap } from "./FriendshipGroupMap";
import type { FriendshipRegion } from "../lib/friendship-map";
import { usePublishedResource } from "../lib/use-published-resource";
import s from "../app/home-institutional.module.css";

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

/** Aceita o payload atual e o legado cru. Grupo sem telefone permanece. Endereço não entra na lista. */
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
    const contact = authorizedWhatsAppContact(typeof data?.contactWhatsApp === "string" ? data.contactWhatsApp : null);
    const photo = typeof data?.photoUrl === "string" && /^https:\/\//i.test(data.photoUrl) ? data.photoUrl : undefined;
    const schedule = typeof data?.meetsAtHint === "string" ? data.meetsAtHint.trim() : "";
    const approximate = typeof data?.approximateLabel === "string" && data.approximateLabel.startsWith("Ponto aproximado")
      ? data.approximateLabel
      : region ? `Ponto aproximado · ${region.name}` : null;
    return [{
      id, name, schedule, region, regionName: region?.name ?? null, approximate, contact, photo,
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
  const [region, setRegion] = useState("");
  const [schedule, setSchedule] = useState("");
  const groups = view.status === "ready" ? view.groups : [];
  const visible = useMemo(() => filterPublishedGroups(groups, region, schedule), [groups, region, schedule]);
  const regions = unique(groups.map(group => group.regionName));
  const schedules = unique(groups.map(group => group.schedule));
  return <section className={s.friendship} id="grupos-de-amizade" aria-labelledby="friendship-groups" data-friendship-state={view.status}>
    <div className={s.purposesWrap}>
      <h2 id="friendship-groups" tabIndex={-1}>Grupos de Amizade</h2>
      <p className={s.friendshipIntro}>Encontros abertos da igreja. O mapa marca a região aproximada, nunca a casa de alguém.</p>
      {view.status === "loading" && <p className={s.friendshipEmpty} role="status">Carregando grupos de amizade…</p>}
      {view.status === "unavailable" && <p className={s.friendshipEmpty} role="alert">Não foi possível carregar os grupos publicados agora.</p>}
      {view.status === "ready" && groups.length === 0 && <p className={s.friendshipEmpty}>Nenhum grupo publicado no momento.</p>}
      {view.status !== "ready" || groups.length === 0 ? <p className={s.friendshipResume}><Link className={s.friendshipCta} href="/login/">Encontrar um grupo</Link></p> : <>
        <div className={s.friendshipFilters}>
          <label>Região
            <select value={region} aria-label="Filtrar por região" onChange={event => setRegion(event.target.value)}>
              <option value="">Todas as regiões</option>
              {regions.map(item => <option key={item} value={item}>{item}</option>)}
            </select>
          </label>
          <label>Horário
            <select value={schedule} aria-label="Filtrar por horário" onChange={event => setSchedule(event.target.value)}>
              <option value="">Todos os horários</option>
              {schedules.map(item => <option key={item} value={item}>{item}</option>)}
            </select>
          </label>
        </div>
        <FriendshipGroupMap groups={visible.flatMap(group => group.region ? [{ id: group.id, name: group.name, region: group.region }] : [])} />
        {visible.length === 0 && <p className={s.friendshipEmpty}>Nenhum grupo neste filtro. <button type="button" onClick={() => { setRegion(""); setSchedule(""); }}>Limpar filtro</button></p>}
        <ul>
          {visible.map(group => {
            const groupId = safeGroupId(group.id);
            return <li key={group.id} id={groupId ? `grupo-${groupId}` : undefined}>
              {group.photo && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={group.photo} alt="" loading="lazy" />
              )}
              <h3>{group.name}</h3>
              <p>{group.schedule || "Horário a combinar com a liderança"}</p>
              {group.approximate && <p>{group.approximate}</p>}
              {groupId && <Link className={s.friendshipCta} href={`/login/?grupo=${encodeURIComponent(groupId)}`}>Pedir para participar</Link>}
              {group.contact && <a href={"https://wa.me/" + group.contact} target="_blank" rel="noopener noreferrer">Falar com a liderança pelo WhatsApp</a>}
            </li>;
          })}
        </ul>
      </>}
    </div>
  </section>;
}

export function PublishedFriendshipGroups() {
  const state = usePublishedResource("/public/groups", parsePublishedGroups);
  const view: View = state.status === "ready"
    ? { status: "ready", groups: state.data }
    : { status: state.status };
  return <FriendshipGroupsView view={view} />;
}
