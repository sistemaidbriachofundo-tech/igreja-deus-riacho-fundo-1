"use client";

import { safeGroupId, sortByName } from "@idbrf/shared";
import { useEffect, useState } from "react";
import { botanicalPalette, publicGroupDeck, anchoredGroupId } from "../lib/rf1-layout";
import { FriendshipGroupMap } from "./FriendshipGroupMap";
import type { FriendshipPlace } from "../lib/friendship-map";
import { apiGet, apiPost } from "../lib/api";
import { dasError } from "../lib/das-operations";
import s from "./connection-desk.module.css";
import { useActionConfirmation } from "./ui/ActionConfirmation";

type RequestStatus = "PENDING" | "APPROVED" | "DECLINED" | "MEMBER";
type Region = { id: number; name: string; latitude: number; longitude: number };
type Group = {
  id: string; name: string; meetsAtHint: string | null; status: RequestStatus | null;
  photoUrl?: string | null; leaderName?: string | null; meetingAddress?: string | null; leads?: boolean;
  meetingRegion?: Region | null; approximateLabel?: string | null; contactWhatsApp?: string | null;
};
type Request = { id: string; status: RequestStatus; group: { name: string }; person: { displayName: string } };
const statusLabel: Record<RequestStatus, string> = {
  PENDING: "Aguardando resposta", APPROVED: "Pedido aceito", DECLINED: "Pedido recusado", MEMBER: "Você participa",
};

/** A API manda o texto no JSON. O status 403 não pode esconder a explicação do cadastro inativo. */
export function groupRequestFault(error: unknown): string {
  const raw = error instanceof Error ? error.message : "";
  let message = raw;
  if (raw.trim().startsWith("{")) {
    try {
      const parsed = JSON.parse(raw) as { message?: unknown };
      if (typeof parsed.message === "string") message = parsed.message;
    } catch { /* o texto bruto segue para o fallback */ }
  }
  if (message.includes("cadastro precisa estar ativo")) {
    return "O cadastro precisa estar ativo na congregação. A secretaria reativa o cadastro sem transformar o convidado em membro e sem abrir a área restrita.";
  }
  if (message.includes("cadastro desta pessoa está inativo")) {
    return "O cadastro desta pessoa está inativo. A secretaria reativa sem ampliar o papel.";
  }
  return dasError(error);
}

export function GroupRequests({ token, manage = false, hideEmpty = false }: { token: string; manage?: boolean; hideEmpty?: boolean }) {
  const { confirm, confirmation } = useActionConfirmation();
  const [groups, setGroups] = useState<Group[]>();
  const [requests, setRequests] = useState<Request[]>();
  const [busy, setBusy] = useState("");
  const [fault, setFault] = useState("");
  const [message, setMessage] = useState("");
  const [revision, setRevision] = useState(0);
  const [region, setRegion] = useState("");
  const [schedule, setSchedule] = useState("");
  const [query, setQuery] = useState("");
  const [pickedId, setPickedId] = useState("");
  const [followAddress, setFollowAddress] = useState(true);

  useEffect(() => {
    let current = true;
    setFault("");
    const load = manage
      ? apiGet<{ requests: Request[] }>("/group-requests/inbox", token).then(result => {
        if (current) setRequests(sortByName(result.requests, request => request.person.displayName));
      })
      : apiGet<{ groups: Group[] }>("/group-requests/catalog", token).then(result => {
        if (current) setGroups(result.groups);
      });
    void load.catch(() => { if (current) setFault("Não foi possível consultar os Grupos de Amizade."); });
    return () => { current = false; };
  }, [token, manage, revision]);

  useEffect(() => {
    const anchor = window.location.hash.slice(1);
    if (requests && anchor.startsWith("pedido-")) document.getElementById(anchor)?.scrollIntoView({ block: "center" });
    if (!groups || !anchor.startsWith("grupo-")) return;
    const id = anchor.slice("grupo-".length);
    if (!groups.some(group => group.id === id)) return;
    setRegion("");
    setSchedule("");
    setQuery("");
    setPickedId(id);
    window.requestAnimationFrame(() => document.getElementById(anchor)?.scrollIntoView({ block: "center" }));
  }, [requests, groups]);

  async function request(group: Group) {
    setBusy(group.id);
    setFault("");
    setMessage("");
    try {
      const result = await apiPost<{ status: RequestStatus }>("/group-requests/groups/" + encodeURIComponent(group.id), token);
      setGroups(current => current?.map(item => item.id === group.id ? { ...item, status: result.status } : item));
      setMessage(result.status === "PENDING" ? "Pedido enviado ao responsável pelo grupo." : statusLabel[result.status]);
    } catch (error) {
      setFault(groupRequestFault(error));
    } finally {
      setBusy("");
    }
  }

  async function decide(item: Request, approved: boolean) {
    setBusy(item.id);
    setFault("");
    setMessage("");
    try {
      if (!(await confirm({
        title: approved ? "Aceitar o pedido de entrada?" : "Recusar o pedido de entrada?",
        subject: item.person.displayName + " · " + item.group.name,
        description: approved ? "A pessoa será adicionada ao grupo." : "A pessoa poderá consultar a resposta na área logada.",
        action: approved ? "Aceitar pedido" : "Recusar pedido", tone: approved ? "normal" : "danger",
      }))) return;
      const result = await apiPost<{ status: RequestStatus }>("/group-requests/" + encodeURIComponent(item.id) + "/decision", token, { approved });
      setRequests(current => current?.map(row => row.id === item.id ? { ...row, status: result.status } : row));
      setMessage(statusLabel[result.status]);
    } catch (error) {
      setFault(groupRequestFault(error));
    } finally {
      setBusy("");
    }
  }

  if (hideEmpty && manage && !fault && !requests?.length) return null;

  const location = typeof window === "undefined" ? { hash: "", search: "" } : window.location;
  const shaped = (groups ?? []).map(group => ({
    ...group,
    schedule: group.meetsAtHint ?? "",
    regionName: group.meetingRegion?.name ?? null,
  }));
  const anchoredId = groups ? anchoredGroupId(location.hash, shaped.map(group => group.id), location.search) : "";
  const activeId = pickedId || (followAddress ? anchoredId : "");
  const deck = publicGroupDeck(shaped, { query, region, schedule });
  const requested = activeId ? shaped.find(group => group.id === activeId) : undefined;
  const currentGroup = requested ?? (activeId ? undefined : deck[0]);
  const cardIndex = Math.max(0, shaped.findIndex(group => group.id === currentGroup?.id));
  const cycle = currentGroup && deck.some(group => group.id === currentGroup.id) ? deck : shaped;
  function showGroup(offset: number) {
    if (!cycle.length || !currentGroup) return;
    const index = Math.max(0, cycle.findIndex(group => group.id === currentGroup.id));
    setFollowAddress(false);
    setPickedId(cycle[(index + offset + cycle.length) % cycle.length]?.id ?? "");
  }
  const regions = [...new Set((groups ?? []).flatMap(group => group.meetingRegion?.name ? [group.meetingRegion.name] : []))];
  const schedules = [...new Set((groups ?? []).flatMap(group => group.meetsAtHint ? [group.meetsAtHint] : []))];
  const places: FriendshipPlace[] = [];
  for (const group of deck) {
    if (group.meetingRegion) places.push({ id: group.id, name: group.name, region: group.meetingRegion });
    else if (group.meetingAddress) places.push({ id: group.id, name: group.name, address: group.meetingAddress });
  }
  return <section className={s.section} id={manage ? undefined : "grupos-de-amizade"} aria-label={manage ? "Pedidos de entrada em grupos" : "Grupos de Amizade"}>
    {confirmation}
    <h2>{manage ? "Pedidos de entrada" : "Grupos de Amizade"}</h2>
    {!manage && groups && groups.length > 0 && <div className={s.requestActions}>
      <label className={s.rosterField}>Busca
        <input value={query} aria-label="Buscar grupo" onChange={event => { setQuery(event.target.value); setPickedId(""); setFollowAddress(false); }} />
      </label>
      <label className={s.rosterField}>Região
        <select value={region} aria-label="Filtrar por região" onChange={event => setRegion(event.target.value)}>
          <option value="">Todas as regiões</option>
          {regions.map(item => <option key={item} value={item}>{item}</option>)}
        </select>
      </label>
      <label className={s.rosterField}>Horário
        <select value={schedule} aria-label="Filtrar por horário" onChange={event => setSchedule(event.target.value)}>
          <option value="">Todos os horários</option>
          {schedules.map(item => <option key={item} value={item}>{item}</option>)}
        </select>
      </label>
    </div>}
    {!manage && groups && <FriendshipGroupMap groups={places} selectedRegion={region} onSelectRegion={name => { setRegion(current => current === name ? "" : name); setPickedId(""); }} />}
    {message && <p role="status">{message}</p>}
    {fault && <p className={s.notice} role="alert">{fault} <button className={s.retry} onClick={() => setRevision(value => value + 1)}>Atualizar</button></p>}
    {manage && requests?.length === 0 && <p className={s.notice}>Nenhum pedido nos grupos que você lidera.</p>}
    {!manage && groups?.length === 0 && <p className={s.notice}>Nenhum grupo recebe pedidos neste momento.</p>}
    {!manage && activeId && !currentGroup && <p className={s.notice} role="status">O grupo indicado não está disponível para pedidos.</p>}
    {!manage && groups && groups.length > 0 && deck.length === 0 && <p className={s.notice}>Nenhum grupo neste filtro. <button type="button" className={s.retry} onClick={() => { setRegion(""); setSchedule(""); setQuery(""); }}>Limpar filtro</button></p>}
    <div className={manage ? s.requestQueue : s.groups}>
      {manage ? requests?.map(item => <article className={s.group} key={item.id} id={"pedido-" + item.id}>
        <h3>{item.person.displayName}</h3><p>{item.group.name}</p>
        <span className={s.groupState} data-status={item.status}>{statusLabel[item.status]}</span>
        {item.status === "PENDING" && <div className={s.requestActions}>
          <button className={s.primaryAction} type="button" disabled={Boolean(busy)} onClick={() => void decide(item, true)}>Aceitar</button>
          <button className={s.retry} type="button" disabled={Boolean(busy)} onClick={() => void decide(item, false)}>Recusar</button>
        </div>}
      </article>) : currentGroup ? (
        <article className={s.group} key={currentGroup.id} id={safeGroupId(currentGroup.id) ? "grupo-" + safeGroupId(currentGroup.id) : undefined} style={botanicalPalette(Math.max(cardIndex, 0))} data-group-ficha={currentGroup.id}>
          {currentGroup.photoUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img className={s.groupPhoto} src={currentGroup.photoUrl} alt="" loading="lazy" />
          )}
          <h3>{currentGroup.name}</h3>{currentGroup.meetsAtHint && <p>{currentGroup.meetsAtHint}</p>}
          {currentGroup.leaderName && <p>Liderança · {currentGroup.leaderName}</p>}
          {currentGroup.approximateLabel && <p>{currentGroup.approximateLabel}</p>}
          {!currentGroup.regionName && <p>Este grupo não tem região no mapa e continua na lista.</p>}
          <div className={s.requestActions}>
            <button type="button" className={s.retry} onClick={() => showGroup(-1)}>Anterior</button>
            <button type="button" className={s.retry} onClick={() => showGroup(1)}>Próximo</button>
          </div>
          {currentGroup.status ? <span className={s.groupState} data-status={currentGroup.status}>{currentGroup.leads ? "Você lidera este grupo" : statusLabel[currentGroup.status]}</span> : <button className={s.retry} type="button" disabled={Boolean(busy)} onClick={() => void request(currentGroup)}>Pedir para participar</button>}
        </article>
      ) : null}
      {!manage && deck.length > 1 && <div className={s.requestActions}>
        {deck.map(group => <button key={group.id} type="button" className={s.retry} aria-current={group.id === currentGroup?.id ? "true" : undefined} onClick={() => { setFollowAddress(false); setPickedId(group.id); }}>{group.name}</button>)}
      </div>}
    </div>
  </section>;
}
