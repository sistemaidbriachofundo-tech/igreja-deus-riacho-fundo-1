"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { apiGet, apiGetBlob, apiPatch, apiPost, ApiRequestError, loadStoredToken } from "../../lib/api";
import { dasError, churchLocalToISO } from "../../lib/das-operations";
import { AppNavLink, usePersonaAccess } from "../AppShell";
import { Alert } from "../ui/Alert";
import { Modal } from "../ui/Modal";
import { PageHeader } from "../ui/PageHeader";
import { ServiceOrderPlannerPanel } from "./ServiceOrderPlannerPanel";
import { ServiceOrderTeamPanel } from "./ServiceOrderTeamPanel";
import { ServiceOrderDelegation } from "../organization/ServiceOrderDelegation";
import { organizationRequest, type MyOrganizationAccess } from "../../lib/church-organization";
import { cultoLinkTarget } from "./service-order-link";
import { FLOOR_STATUS, liturgyCaption, RIACHO_LITURGY_TEMPLATE, type FloorPost } from "./service-order-liturgy";
import ui from "../ui/ui.module.css";
import s from "./service-order.module.css";

type OrderPerson = { id: string; displayName: string; isMinor: boolean; roles: string[]; sources: string[] };
type OrderPeopleResponse = { people: OrderPerson[]; qualified: number; notice: string };

/** Liturgia de RF1: pessoa selecionada vem da membresia ativa, não de texto livre. */
function roleForMoment(title: string): string | null {
  if (/mídia|midia|vídeo|video|idb news|projeção|transmissão/i.test(title)) return "media";
  if (/instrumental|backstage/i.test(title)) return "instrumental";
  if (/bênção|benção|oração|oracao|intercessão/i.test(title)) return "prayer";
  if (/generosidade|oferta|coleta/i.test(title) && !/louvor/i.test(title)) return "generosity";
  if (/prega|palavra|ministrac|sermão/i.test(title)) return "preacher";
  if (/dirig|direção/i.test(title)) return "director";
  if (/louvor|adora|música/i.test(title)) return "praise";
  if (/acolh|boas.vindas|recep/i.test(title)) return "welcome";
  return null;
}

type OrderItem = { title: string; minutes?: number | null; responsible?: string | null; responsiblePersonId?: string | null; microphone?: string | null; equipment?: string | null; notes?: string | null };
type Order = {
  id: string;
  updatedAt: string;
  title: string;
  serviceAt: string;
  notes?: string | null;
  items: OrderItem[];
  status: "DRAFT" | "APPROVED" | "PUBLISHED";
};

function orderError(error: unknown) {
  if (error instanceof ApiRequestError && error.message.includes("SERVICE_ORDER_DUPLICATE")) {
    return "Já existe uma ordem para este culto. Atualize a lista para abri-la.";
  }
  return dasError(error);
}

const statusLabel = { DRAFT: "Rascunho", APPROVED: "Aprovada", PUBLISHED: "Publicada" };
const displayDate = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo", dateStyle: "full", timeStyle: "short",
});
const inputDate = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

function orderDate(value: string) {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? displayDate.format(date) : "Data indisponível";
}

function OrderFloor({ orderId, token, preset }: { orderId: string; token: string; preset?: FloorPost[] }) {
  const [posts, setPosts] = useState<FloorPost[] | null>(preset ?? null);
  const [note, setNote] = useState("");
  function load() {
    if (posts || preset) return;
    void apiGet<{ posts: FloorPost[] }>(`/service-orders/${encodeURIComponent(orderId)}/floor`, token, { fresh: true })
      .then(result => setPosts(result.posts))
      .catch(() => setNote("Não foi possível consultar a escala publicada deste horário."));
  }
  return <section className={s.floor} aria-label="Mapa da escala">
    <button type="button" className={ui.workspaceQuiet} onClick={load}>Mapa da escala</button>
    {note && <p role="alert">{note}</p>}
    {posts && posts.length === 0 && <p>Nenhuma escala publicada com postos para este horário.</p>}
    {posts && posts.length > 0 && <ul className={s.floorGrid}>{posts.map((post, index) => <li key={index}>
      <strong>{post.teamLabel}</strong>
      <span>{[post.zone, post.sector, post.position, post.location].filter(Boolean).join(" · ")}</span>
      <span>{post.name} · {FLOOR_STATUS[post.status]}</span>
    </li>)}</ul>}
  </section>;
}

function editorItem(item?: OrderItem) {
  return {
    key: crypto.randomUUID(),
    title: item?.title ?? "",
    minutes: item?.minutes == null ? "" : String(item.minutes),
    responsible: item?.responsible ?? "",
    responsiblePersonId: item?.responsiblePersonId ?? null,
    microphone: item?.microphone ?? "", equipment: item?.equipment ?? "", notes: item?.notes ?? "",
  };
}

function OrderEditor({ order, token, onClose, onSaved, limits }: {
  order: Order | null; token: string; onClose: () => void; onSaved: (order: Order) => void;
  limits: { maxItems: number; maxItemMinutes: number };
}) {
  const [items, setItems] = useState(() => (order?.items.length ? order.items : RIACHO_LITURGY_TEMPLATE).map(editorItem));
  const [members, setMembers] = useState<OrderPerson[]>([]);
  const [directoryPhase, setDirectoryPhase] = useState<"loading" | "ready" | "error">("loading");
  useEffect(() => {
    let live = true;
    void apiGet<OrderPeopleResponse>("/service-orders/planning/people", token, { fresh: true })
      .then(data => { if (live) { setMembers(data.people); setDirectoryPhase("ready"); } })
      .catch(() => { if (live) setDirectoryPhase("error"); });
    return () => { live = false; };
  }, [token]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  function move(index: number, direction: -1 | 1) {
    setItems(current => {
      const next = [...current];
      const target = index + direction;
      if (target < 0 || target >= next.length) return current;
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const title = String(form.get("title") ?? "").trim();
    const serviceAt = churchLocalToISO(String(form.get("serviceAt") ?? ""));
    const notes = String(form.get("notes") ?? "").trim();
    if (!title || !serviceAt || items.some(item => !item.title.trim())) {
      setError("Preencha o título, o horário do culto e o nome de cada etapa.");
      return;
    }
    const input = {
      title, serviceAt, notes, ...(order ? { expectedUpdatedAt: order.updatedAt } : {}),
      items: items.map(item => ({
        title: item.title.trim(),
        ...(item.minutes !== "" ? { minutes: Number(item.minutes) } : {}),
        ...(item.responsible.trim() ? { responsible: item.responsible.trim() } : {}),
        ...(item.responsiblePersonId ? { responsiblePersonId: item.responsiblePersonId } : {}),
        ...(item.microphone.trim() ? { microphone: item.microphone.trim() } : {}),
        ...(item.equipment.trim() ? { equipment: item.equipment.trim() } : {}),
        ...(item.notes.trim() ? { notes: item.notes.trim() } : {}),
      })),
    };
    setBusy(true);
    setError("");
    try {
      const result = order
        ? await apiPatch<Order | { order: Order }>(`/service-orders/${encodeURIComponent(order.id)}`, token, input)
        : await apiPost<Order | { order: Order }>("/service-orders", token, input);
      onSaved("order" in result ? result.order : result);
    } catch (error) {
      setError(orderError(error));
    } finally {
      setBusy(false);
    }
  }

  return <Modal open appearance="workspace" size="wide" title={order ? "Editar ordem de culto" : "Preparar ordem de culto"}
    description={order?.status === "APPROVED" ? "Salvar alterações devolve o roteiro para nova aprovação." : undefined}
    onClose={() => { if (!busy) onClose(); }}>
    <form className={s.form} onSubmit={save}>
      <fieldset disabled={busy} className={s.fieldset}>
        <div className={s.grid}>
          <label>Nome do culto<input name="title" required maxLength={160} defaultValue={order?.title} /></label>
          <label>Dia e hora de Brasília<input name="serviceAt" required type="datetime-local"
            defaultValue={order ? inputDate.format(new Date(order.serviceAt)).replace(" ", "T") : ""} /></label>
        </div>
        <label>Orientações para a equipe<textarea name="notes" rows={2} maxLength={4000} defaultValue={order?.notes ?? ""} /></label>
        <section className={s.form} aria-label="Sequência do culto">
          <h3>Sequência do culto</h3>
          {directoryPhase === "loading" && <p role="status">Buscando membros, pastores e líderes cadastrados para a Ordem de Culto…</p>}
          {directoryPhase === "error" && <p role="alert">Não foi possível consultar o catálogo de pessoas. Você pode editar o roteiro, mas confira os responsáveis antes de publicar.</p>}
          {directoryPhase === "ready" && <p className={s.directoryInfo} role="status">
            <strong>{members.length} membros ativos</strong> encontrados nesta congregação; {members.filter(p => p.roles.length).length} com função documentada para este rodízio.
            Pastores e líderes do Louvor/Atmosfera aparecem entre as opções. Outras designações exigem conferência pastoral.
          </p>}
          {items.map((item, index) => <fieldset key={item.key} className={s.step}>
            <legend>Etapa {index + 1}</legend>
            <div className={s.stepGrid}>
              <label>Atividade<input required maxLength={160} value={item.title}
                onChange={e => setItems(current => current.map(row => row.key === item.key ? { ...row, title: e.target.value } : row))} /></label>
              <label>Duração em minutos<input type="number" min={1} max={limits.maxItemMinutes} value={item.minutes}
                onChange={e => setItems(current => current.map(row => row.key === item.key ? { ...row, minutes: e.target.value } : row))} /></label>
              <label>Responsável cadastrado
                <select className={s.personSelect} aria-label={`Responsável cadastrado da etapa ${index+1}`} value={item.responsiblePersonId ?? ""}
                  disabled={directoryPhase !== "ready"}
                  onChange={e => {
                    const choice = members.find(p => p.id === e.target.value);
                    setItems(current => current.map(row => row.key === item.key ?
                      { ...row, responsiblePersonId: choice?.id ?? null, responsible: choice?.displayName ?? row.responsible } : row));
                  }}>
                  <option value="">A definir / preencher manualmente</option>
                  {item.responsiblePersonId && !members.some(p => p.id === item.responsiblePersonId) &&
                    <option value={item.responsiblePersonId}>{item.responsible} (vínculo anterior; conferir)</option>}
                  <optgroup label="Com função cadastrada para este momento">
                    {members.filter(p => !p.isMinor && (roleForMoment(item.title) ?
                      p.roles.includes(roleForMoment(item.title)!) : p.roles.length > 0)).map(p =>
                      <option key={p.id} value={p.id}>{p.displayName} · {p.sources[0] ?? "Função reconhecida"}</option>)}
                  </optgroup>
                  <optgroup label="Demais membros ativos — validar designação pastoral">
                    {members.filter(p => !p.isMinor && !(roleForMoment(item.title) ?
                      p.roles.includes(roleForMoment(item.title)!) : p.roles.length > 0)).map(p =>
                      <option key={p.id} value={p.id}>{p.displayName}</option>)}
                  </optgroup>
                </select>
              </label>
              <label>Nome / orientação da função<input maxLength={80} value={item.responsible}
                onChange={e => setItems(current => current.map(row => row.key === item.key ? { ...row, responsible: e.target.value, responsiblePersonId: null } : row))} /></label>
            </div>
            {item.responsiblePersonId ? <p className={s.selectionInfo}>Vinculado à ficha da pessoa · será registrado no histórico do rodízio.</p>
              : <p className={s.selectionInfo}>Responsável não vinculado ao cadastro. Para contar no rodízio mensal, selecione a pessoa acima.</p>}
            <div className={s.stepGrid}>
              <label>Microfone<input maxLength={100} value={item.microphone} onChange={e => setItems(current => current.map(row => row.key === item.key ? { ...row, microphone: e.target.value } : row))} /></label>
              <label>Equipamentos<input maxLength={280} value={item.equipment} onChange={e => setItems(current => current.map(row => row.key === item.key ? { ...row, equipment: e.target.value } : row))} /></label>
              <label>Orientações<input maxLength={700} value={item.notes} onChange={e => setItems(current => current.map(row => row.key === item.key ? { ...row, notes: e.target.value } : row))} /></label>
            </div>
            <div className={s.actions}>
              <button type="button" className={ui.workspaceQuiet} aria-label={`Subir etapa ${index + 1}`} disabled={index === 0} onClick={() => move(index, -1)}>Subir</button>
              <button type="button" className={ui.workspaceQuiet} aria-label={`Descer etapa ${index + 1}`} disabled={index === items.length - 1} onClick={() => move(index, 1)}>Descer</button>
              <button type="button" className={ui.workspaceQuiet} aria-label={`Remover etapa ${index + 1}`} disabled={items.length === 1}
                onClick={() => setItems(current => current.filter(row => row.key !== item.key))}>Remover</button>
            </div>
          </fieldset>)}
          <div><button type="button" className={ui.workspaceSecondary} disabled={items.length >= limits.maxItems}
            onClick={() => setItems(current => [...current, editorItem()])}>Adicionar etapa</button></div>
        </section>
      </fieldset>
      {error && <p role="alert">{error}</p>}
      <div className={s.actions}>
        <button type="submit" className={ui.workspacePrimary} disabled={busy}>{busy ? "Salvando…" : "Salvar rascunho"}</button>
        <button type="button" className={ui.workspaceSecondary} disabled={busy} onClick={onClose}>Cancelar</button>
      </div>
    </form>
  </Modal>;
}

export function ServiceOrderDesk({ fixture }: {
  fixture?: { orders: Order[]; floors?: Record<string, FloorPost[]> };
} = {}) {
  const access = usePersonaAccess();
  const legacyPastor = access.kind === "ready" && access.roles.includes("PASTOR");
  const legacyAdmin = access.kind === "ready" && access.roles.includes("PLATFORM_ADMIN");
  const permissions = access.kind === "ready" && !fixture && access.systemFunctions
    ? access.systemFunctions.service_order
    : { read: legacyPastor || legacyAdmin, write: legacyPastor, approve: legacyPastor, publish: legacyPastor,
        revise: legacyPastor, configure: legacyPastor, delegate: false };
  const canEdit = permissions.write;
  const permitted = permissions.read;
  const [limits, setLimits] = useState({ maxItems: 40, maxItemMinutes: 180 });
  const [orders, setOrders] = useState<Order[] | null>(fixture?.orders ?? null);
  const [screen, setScreen] = useState<"calendar" | "editor" | "team" | "rules" | "live" | "delegation">(fixture ? "editor" : "calendar");
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [editor, setEditor] = useState<{ order: Order | null } | null>(null);
  const [decision, setDecision] = useState<{ order: Order; action: "approve" | "publish" } | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const token = fixture ? "fixture" : (permitted ? loadStoredToken() : null);
  useEffect(() => {
    if (fixture || !token) return;
    let active = true;
    void apiGet<{ orders: Order[] }>("/service-orders", token).then(
      result => { if (active) { setOrders(result.orders); setError(""); } },
      error => { if (active) { setOrders(null); setError(orderError(error)); } },
    );
    return () => { active = false; };
  }, [token, revision, fixture]);

  useEffect(() => {
    if (fixture || !token) return;
    let active = true;
    void organizationRequest<MyOrganizationAccess>("/me").then(result => {
      if (active && result.serviceOrderLimits) setLimits(result.serviceOrderLimits);
    }).catch(() => { /* O servidor valida os limites ao salvar. */ });
    return () => { active = false; };
  }, [fixture, token]);

  async function downloadPdf(order: Order) {
    if (!token) return;
    try {
      const blob = await apiGetBlob(`/service-orders/${encodeURIComponent(order.id)}/pdf`, token);
      const url = URL.createObjectURL(blob);
      const element = document.createElement("a");
      element.href = url;
      element.download = "ordem-de-culto.pdf";
      element.click();
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
    } catch (error) { setError(orderError(error)); }
  }

  async function revise(order: Order) {
    if (!token || !permissions.revise || busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await apiPost<Order>(`/service-orders/${encodeURIComponent(order.id)}/revise`, token, { expectedUpdatedAt: order.updatedAt });
      update(result);
      setNotice("A publicação ficou na auditoria e a ordem voltou a rascunho.");
    } catch (error) {
      setError(orderError(error));
    } finally {
      setBusy(false);
    }
  }

  async function copyLink(order: Order) {
    const url = new URL(window.location.href);
    url.searchParams.set("culto", order.id);
    try {
      await navigator.clipboard.writeText(url.toString());
      setNotice("Link de leitura copiado. Ele continua exigindo acesso autorizado à Ordem do Culto.");
    } catch {
      setError("Não foi possível copiar o link de leitura neste navegador.");
    }
  }

  function update(order: Order) {
    setOrders(current => [...(current ?? []).filter(row => row.id !== order.id), order]);
    setRevision(current => current + 1);
  }

  async function submitDecision() {
    if (!token || !decision || !permissions[decision.action] || busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await apiPost<Order | { order: Order }>(`/service-orders/${encodeURIComponent(decision.order.id)}/${decision.action}`, token, { expectedUpdatedAt: decision.order.updatedAt });
      update("order" in result ? result.order : result);
      setNotice(decision.action === "approve" ? "Ordem de culto aprovada." : "Ordem de culto publicada.");
      setDecision(null);
    } catch (error) {
      setError(orderError(error));
    } finally {
      setBusy(false);
    }
  }

  const [linkedId, setLinkedId] = useState<string | null>(null);
  const [linkMiss, setLinkMiss] = useState(false);
  const appliedLink = useRef(false);
  useEffect(() => { setLinkedId(cultoLinkTarget(window.location.search)); }, []);
  useEffect(() => {
    if (!linkedId || !orders || appliedLink.current) return;
    appliedLink.current = true;
    const match = orders.find(order => order.id === linkedId);
    if (!match) {
      setLinkMiss(true);
      return;
    }
    setLinkMiss(false);
    setScreen(match.status === "PUBLISHED" ? "live" : "editor");
    if (match.status !== "PUBLISHED") {
      requestAnimationFrame(() => document.getElementById("culto-" + match.id)?.scrollIntoView({ block: "center" }));
    }
  }, [linkedId, orders]);
  const upcoming = [...(orders ?? [])].sort((a, b) => b.serviceAt.localeCompare(a.serviceAt));
  return <div className={s.page}>
    <PageHeader appearance="workspace" heading="h1" title={access.systemFunctions?.labels.service_order ?? "Ordem de Culto"}
      description="Organize a sequência dos cultos e acompanhe os roteiros aprovados e publicados."
      actions={<div className={s.actions}>
        {canEdit && token && screen === "editor" && <button type="button" className={ui.workspacePrimary} onClick={() => setEditor({ order: null })}>Nova ordem de culto</button>}
        {(legacyPastor || legacyAdmin || fixture) && <>
          <AppNavLink className={ui.workspaceSecondary} href="/app/servir/atmosfera/">Escalas Atmosfera</AppNavLink>
          <AppNavLink className={ui.workspaceSecondary} href="/app/servir/louvor/">Escalas Louvor</AppNavLink>
          <AppNavLink className={ui.workspaceSecondary} href="/app/pastoral/">Voltar à Pastoral</AppNavLink>
        </>}
      </div>} />
    {linkMiss && <p role="status">Este link não corresponde a uma ordem desta congregação.</p>}
    {permitted && <nav className={s.ocTabs} aria-label="Seções da Ordem de Culto">
      {([
        ["calendar", "Calendário"], ["editor", "Roteiro"], ["team", "Integrantes"], ["rules", "Regras"], ["live", "Modo culto"],
        ...(permissions.delegate ? [["delegation", "Pessoas de apoio"] as const] : []),
      ] as const).map(([id, name]) => <button key={id} type="button"
        aria-current={screen === id ? "page" : undefined} data-selected={screen === id}
        onClick={() => setScreen(id)}>{name}</button>)}
    </nav>}
    {permitted && token && screen === "delegation" && permissions.delegate && <ServiceOrderDelegation />}
    {permitted && token && screen === "team" && <ServiceOrderTeamPanel token={token} canEdit={canEdit} />}
    {permitted && token && (screen === "calendar" || screen === "rules" || screen === "live") &&
      <ServiceOrderPlannerPanel key={token} token={token}
        canEdit={screen === "rules" ? permissions.configure : canEdit} view={screen} orders={orders ?? []} preferredLiveId={linkedId}
        floors={fixture?.floors} onGenerated={() => setRevision(n => n + 1)} />}
    {screen === "editor" && permitted && <>
      {notice && <p role="status">{notice}</p>}
      {error && !decision && <Alert appearance="workspace" tone="danger" title="Informe da Ordem de Culto">{error}
        <div><button type="button" className={ui.workspaceSecondary} onClick={() => setRevision(current => current + 1)}>Tentar novamente</button></div></Alert>}
      {!orders && !error && <p role="status">Carregando ordens de culto…</p>}
      {orders?.length === 0 && <p className={ui.workspaceSurface}>Nenhuma ordem de culto cadastrada.</p>}
      <div className={s.list}>{upcoming.map(order => <article key={order.id} id={`culto-${order.id}`} data-target={linkedId === order.id} className={`${ui.workspaceSurface} ${s.card}`}>
        <header className={s.cardHeader}><div><h2>{order.title}</h2><time dateTime={order.serviceAt}>{orderDate(order.serviceAt)}</time>
          <p className={s.clockNote}>{liturgyCaption(order.serviceAt, order.items)}</p></div>
          <span className={s.status} data-status={order.status}>{statusLabel[order.status]}</span></header>
        {order.notes && <p className={s.notes}>{order.notes}</p>}
        <ol className={s.items}>{order.items.map((item, index) => <li key={index}><strong>{item.title}</strong>
          {(item.responsible || item.minutes) && <span>{[item.responsible, item.minutes ? `${item.minutes} min` : ""].filter(Boolean).join(" · ")}</span>}
          {(item.microphone || item.equipment || item.notes) && <span>{[
            item.microphone ? `Microfone: ${item.microphone}` : "",
            item.equipment ? `Equipamento: ${item.equipment}` : "",
            item.notes ?? "",
          ].filter(Boolean).join(" · ")}</span>}
        </li>)}</ol>
        {token && <OrderFloor orderId={order.id} token={token} preset={fixture?.floors?.[order.id]} />}
        <div className={s.actions}>
          <button type="button" className={ui.workspaceSecondary} onClick={() => void downloadPdf(order)}>Baixar PDF</button>
          <button type="button" className={ui.workspaceQuiet} onClick={() => void copyLink(order)}>Copiar link de leitura</button>
          {permissions.revise && order.status === "PUBLISHED" && <button type="button" className={ui.workspaceSecondary} disabled={busy} onClick={() => void revise(order)}>Revisar publicação</button>}
        </div>
        {(canEdit || permissions.approve || permissions.publish) && <div className={s.actions}>
          {canEdit && order.status !== "PUBLISHED" && <button type="button" className={ui.workspaceSecondary} onClick={() => setEditor({ order })}>Editar</button>}
          {permissions.approve && order.status === "DRAFT" && <button type="button" className={ui.workspacePrimary} onClick={() => { setError(""); setDecision({ order, action: "approve" }); }}>Aprovar roteiro</button>}
          {permissions.publish && order.status === "APPROVED" && <button type="button" className={ui.workspacePrimary}
            onClick={() => { setError(""); setDecision({ order, action: "publish" }); }}>Publicar roteiro</button>}
        </div>}
      </article>)}</div>
    </>}
    {access.kind === "ready" && !permitted && <p role="status">Área reservada à Pastoral e à Administração.</p>}
    {editor && token && <OrderEditor limits={limits} key={editor.order?.id ?? "new"} order={editor.order} token={token} onClose={() => setEditor(null)}
      onSaved={order => { update(order); setEditor(null); setNotice("Rascunho salvo."); }} />}
    {decision && <Modal open appearance="workspace" title={decision.action === "approve" ? "Aprovar ordem de culto?" : "Publicar ordem de culto?"}
      description={decision.order.title} onClose={() => { if (!busy) setDecision(null); }}>
      {error && <p role="alert">{error}</p>}
      <button type="button" className={ui.workspacePrimary} disabled={busy} onClick={() => void submitDecision()}>
        {busy ? "Registrando…" : decision.action === "approve" ? "Confirmar aprovação" : "Confirmar publicação"}
      </button>
    </Modal>}
  </div>;
}
