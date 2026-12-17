"use client";

import { isAdminEnabled } from "../../lib/admin-environment";
import { useEffect, useMemo, useState } from "react";
import { ApiRequestError, apiGet, apiPost, getApiBaseUrl, loadStoredToken, type LoginResult } from "../../lib/api";
import { dasError } from "../../lib/das-operations";
import { withBasePath } from "../../lib/paths";
import { loadMinistryBoard, type MinistryBoardData } from "../../lib/ministry-presentation";
import { meuEspacoHref } from "../../lib/ministry-view";
import {
  parseMyAgenda,
  SERVING_SURFACES,
  type PersonalAssignment,
  type ServingSurfaceId,
} from "../../lib/serving-rosters";
import { AppNavLink } from "../AppShell";
import { ConnectionJourney } from "./ConnectionJourney";
import { MonthlyServiceSurvey } from "./MonthlyServiceSurvey";
import { RosterNotifications } from "./RosterNotifications";
import { GroupRequests } from "../GroupRequests";
import { MemberSpace } from "./MemberSpace";
import { ServingTeamInvitations } from "./ServingTeamInvitations";
import { RosterShowcase } from "../ministry/RosterShowcase";
import { ServingFrame } from "./ServingFrame";
import styles from "./serving.module.css";

type Surface = ServingSurfaceId | "membro";
type Phase = "disabled" | "anonymous" | "loading" | "ready" | "error";

const COPY: Record<Surface, { title: string; lead: string }> = {
  atmosfera: {
    title: "Atmosfera",
    lead: "Mesma mesa de escalas do Louvor: mês, cultos, equipes e publicação.",
  },
  louvor: {
    title: "Louvor",
    lead: "Mesa Kairos: cultos, funções, sorteio do mês e publicação.",
  },
  membro: {
    title: "Minha escala",
    lead: "Consulte seus horários e confirme sua participação.",
  },
};

function surfaceSlug(surface: ServingSurfaceId): string {
  return SERVING_SURFACES[surface].slugs[0];
}

export function ServingWorkspace({ surface }: { surface: Surface }) {
  const enabled = isAdminEnabled();
  const [phase, setPhase] = useState<Phase>(enabled ? "loading" : "disabled");
  const [token, setToken] = useState("");
  const [user, setUser] = useState<LoginResult["user"] | null>(null);
  const [board, setBoard] = useState<MinistryBoardData | null>(null);
  const [escalaId, setEscalaId] = useState<string | undefined>();
  const [refreshing, setRefreshing] = useState(false);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [agenda, setAgenda] = useState<PersonalAssignment[]>([]);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    if (!enabled) {
      setPhase("disabled");
      return;
    }
    const stored = loadStoredToken();
    if (!stored) {
      setPhase("anonymous");
      return;
    }
    let cancelled = false;
    setRefreshing(true);
    setPhase((current) => (current === "ready" ? current : "loading"));
    void (async () => {
      try {
        const me = await apiGet<LoginResult["user"]>("/auth/me", stored);
        if (cancelled) return;
        if (surface === "membro") {
          const agendaBody = await apiGet<unknown>("/rosters/me", stored);
          if (cancelled) return;
          const parsed = parseMyAgenda(agendaBody);
          if (parsed.personId !== me.personId) {
            throw new Error("Formato inesperado: a agenda não é da pessoa autenticada.");
          }
          setAgenda(parsed.assignments);
          setBoard(null);
          setToken(stored);
          setUser(me);
          setPhase("ready");
          return;
        }
        const next = await loadMinistryBoard({
          token: stored,
          baseUrl: getApiBaseUrl(),
          ministrySlug: surfaceSlug(surface),
        });
        if (cancelled) return;
        setBoard(next);
        setToken(stored);
        setUser(me);
        setPhase("ready");
      } catch (error) {
        if (!cancelled) {
          setNotice(servingError(error));
          setPhase((current) => (current === "ready" ? "ready" : "error"));
        }
      } finally {
        if (!cancelled) setRefreshing(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [enabled, surface, reload]);

  const roles = useMemo(
    () => user?.grants.map((grant) => grant.roleCode) ?? [],
    [user],
  );

  async function run(action: () => Promise<void>, success: string) {
    if (busy) return;
    setBusy(true);
    setNotice("");
    try {
      await action();
      if (surface === "membro") {
        const parsed = parseMyAgenda(await apiGet<unknown>("/rosters/me", token));
        if (parsed.personId !== user?.personId) {
          throw new Error("A sessão mudou. Abra a agenda novamente.");
        }
        setAgenda(parsed.assignments);
      } else {
        setReload((value) => value + 1);
      }
      setNotice(success);
    } catch (error) {
      setNotice(servingError(error));
    } finally {
      setBusy(false);
    }
  }

  const copy = COPY[surface];
  const desk = board?.desk;
  const ministryReady = desk?.kind === "ready" ? desk : null;
  const escalas = board?.escalas;
  const louvor = surface === "louvor";
  const kairos = surface === "louvor" || surface === "atmosfera";
  const memberCount =
    ministryReady?.membership.kind === "ready"
      ? ministryReady.membership.members.filter((member) => member.status === "ATIVO").length
      : null;
  // Na página /servir, o atalho aponta para Minha escala (não para a mesma URL).
  const shortcut = { href: meuEspacoHref(), label: "Abrir Minha escala" };

  return (
    <ServingFrame title={copy.title} lead={copy.lead} personal={surface === "membro"}>
      {phase === "disabled" && (
        <section className={styles.card} role="status">
          <h2>Escalas indisponíveis neste endereço</h2>
        </section>
      )}
      {phase === "anonymous" && (
        <section className={styles.card}>
          <h2>Entrar para continuar</h2>
          <a href={withBasePath("/login/")}>Ir para o login</a>
        </section>
      )}
      {phase === "loading" && (
        <section className={styles.card} role="status">
          Carregando escalas…
        </section>
      )}
      {refreshing && phase === "ready" && (
        <p className={styles.notice} role="status">Atualizando escalas…</p>
      )}
      {phase === "error" && (
        <p className={styles.conflict} role="alert">
          {notice}
        </p>
      )}
      {phase === "ready" && user && surface === "membro" && (
        <>
          <nav className={styles.memberShortcuts} aria-label="Atalhos do membro">
            <AppNavLink href="/app/membros/carteirinha/">Carteirinha</AppNavLink>
            <a href="#member-next-roster">Escalas</a>
            <AppNavLink href="/app/#grupos-de-amizade">Grupos</AppNavLink>
            <AppNavLink href="/app/pedir-oracao/">Oração</AppNavLink>
          </nav>
          <MemberSpace
            assignments={agenda}
            busy={busy}
            notice={notice}
            invitations={<>
              <ServingTeamInvitations token={token} onAccepted={() => setReload(value => value + 1)} />
              <RosterNotifications token={token} mode="invites" onAccepted={() => setReload(value => value + 1)} />
            </>}
            availability={<MonthlyServiceSurvey token={token} />}
            onConfirm={(assignmentId) =>
              void run(
                () => apiPost(`/rosters/assignments/${encodeURIComponent(assignmentId)}/confirm`, token),
                "Presença confirmada.",
              )
            }
            onDecline={(assignmentId) =>
              void run(
                () => apiPost(`/rosters/assignments/${encodeURIComponent(assignmentId)}/decline`, token),
                "Recusa registrada.",
              )
            }
          />
          <GroupRequests token={token} />
          <details className={styles.card}>
            <summary>Outros pedidos (oração, trilha e grupos)</summary>
            <section className={styles.secondaryBlock}>
              <h2>Oração</h2>
              <AppNavLink href="/app/pedir-oracao/">Pedir oração</AppNavLink>
            </section>
            <ConnectionJourney />
            {user.canManageConnection !== true && roles.some(role => ["MEMBRO", "LIDER_MINISTERIO", "SECRETARIA"].includes(role)) &&
              <GroupRequests manage hideEmpty token={token} />}
          </details>
        </>
      )}
      {phase === "ready" && user && surface !== "membro" && desk?.kind === "denied" && (
        <section className={styles.blocked} role="alert" data-scope="forbidden">
          <h2>Sem permissão neste ministério</h2>
          <p>{desk.message || "Peça à Secretaria para verificar seu acesso."}</p>
        </section>
      )}
      {phase === "ready" && user && surface !== "membro" && (desk?.kind === "empty" || desk?.kind === "unauthorized") && (
        <section className={styles.blocked} role="status" data-blocked="ministry">
          <h2>Ministério ainda não disponível nesta conta</h2>
          <p>{desk.message || "Se você faz parte da equipe, peça à Secretaria para verificar seu acesso."}</p>
        </section>
      )}
      {phase === "ready" && user && surface !== "membro" && desk?.kind === "error" && (
        <p className={styles.conflict} role="alert">{desk.message}</p>
      )}
      {phase === "ready" && user && surface !== "membro" && ministryReady && escalas && (
        <>
          {notice && <p className={styles.notice} role="status">{notice}</p>}
          <RosterShowcase
            key={ministryReady.ministry.id}
            ministryId={ministryReady.ministry.id}
            ministryName={ministryReady.ministry.name}
            panel={escalas}
            escalaId={escalaId}
            shortcut={shortcut}
            volunteerPortal={surface === "atmosfera"}
            kairos={kairos}
            louvor={louvor}
            memberCount={memberCount}
            onOpen={setEscalaId}
            actions={token ? {
              token,
              ministryId: ministryReady.ministry.id,
              members: ministryReady.membership.kind === "ready"
                ? ministryReady.membership.members.filter((member) => member.status === "ATIVO")
                : [],
              onRefresh: () => setReload((value) => value + 1),
              onOpen: setEscalaId,
            } : undefined}
          />
        </>
      )}
    </ServingFrame>
  );
}

function servingError(error: unknown): string {
  if (error instanceof Error && error.message.startsWith("Formato inesperado")) {
    return error.message;
  }
  if (error instanceof ApiRequestError) {
    const parsed = readApiBody(error.message);
    if (parsed.code === "ROSTER_SAME_DAY") {
      return "Esta pessoa já tem outra posição ativa neste dia. Nada foi gravado.";
    }
    if (parsed.code === "MINISTRY_SCOPE_FORBIDDEN" || error.status === 403) {
      return "Seu perfil não tem autorização para esta escala.";
    }
    if (parsed.message) return parsed.message;
  }
  return dasError(error);
}

function readApiBody(raw: string): { code?: string; message?: string } {
  try {
    const body = JSON.parse(raw) as { code?: unknown; message?: unknown };
    return {
      code: typeof body.code === "string" ? body.code : undefined,
      message: typeof body.message === "string" ? body.message : undefined,
    };
  } catch {
    return {};
  }
}
