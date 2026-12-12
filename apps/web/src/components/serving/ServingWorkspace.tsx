"use client";

import { isAdminEnabled } from "../../lib/admin-environment";
import { useEffect, useMemo, useState } from "react";
import { ApiRequestError, apiGet, apiPost, loadStoredToken, type LoginResult } from "../../lib/api";
import { churchLocalToISO, dasError } from "../../lib/das-operations";
import { withBasePath } from "../../lib/paths";
import { ministryHref } from "../../lib/ministry-view";
import {
  findSameDayBlocks,
  parseMinistryList,
  parseMyAgenda,
  parseRosterList,
  parseRosterScope,
  pickSurfaceMinistry,
  rostersForMinistry,
  type PersonalAssignment,
  type MinistryView,
  type RosterModuleOption,
  type RosterView,
  type ServingSurfaceId,
} from "../../lib/serving-rosters";
import { AppNavLink } from "../AppShell";
import { ConnectionJourney } from "./ConnectionJourney";
import { MonthlyServiceSurvey } from "./MonthlyServiceSurvey";
import { RosterNotifications } from "./RosterNotifications";
import { GroupRequests } from "../GroupRequests";
import { MemberSpace } from "./MemberSpace";
import { ServingTeamInvitations } from "./ServingTeamInvitations";
import { MonthlyRosterPreview } from "../ministry/MonthlyRosterPreview";
import { MinistryRosterDesk } from "./MinistryRosterDesk";
import { ServingFrame } from "./ServingFrame";
import styles from "./serving.module.css";

type Surface = ServingSurfaceId | "membro";
type Phase = "disabled" | "anonymous" | "loading" | "ready" | "error";

const COPY: Record<Surface, { title: string; lead: string }> = {
  atmosfera: {
    title: "Atmosfera",
    lead: "Posições e equipes para cada culto.",
  },
  louvor: {
    title: "Louvor",
    lead: "Posições e equipes para cada culto.",
  },
  membro: {
    title: "Minha escala",
    lead: "Consulte seus horários e confirme sua participação.",
  },
};

export function ServingWorkspace({ surface }: { surface: Surface }) {
  const enabled = isAdminEnabled();
  const [phase, setPhase] = useState<Phase>(enabled ? "loading" : "disabled");
  const [token, setToken] = useState("");
  const [user, setUser] = useState<LoginResult["user"] | null>(null);
  const [ministries, setMinistries] = useState<MinistryView[]>([]);
  const [rosters, setRosters] = useState<RosterView[]>([]);
  const [modules, setModules] = useState<RosterModuleOption[]>([]);
  const [manageMonth, setManageMonth] = useState(false);
  const [monthOpen, setMonthOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [agenda, setAgenda] = useState<PersonalAssignment[]>([]);
  const [scopeDenied, setScopeDenied] = useState(false);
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
    setPhase(current => current === "ready" ? current : "loading");
    void (async () => {
      try {
        const profile = apiGet<LoginResult["user"]>("/auth/me", stored);
        const [me, agendaBody] = surface === "membro"
          ? await Promise.all([profile, apiGet<unknown>("/rosters/me", stored)])
          : [await profile, null];
        if (cancelled) return;
        setScopeDenied(false);
        setModules([]);
        setManageMonth(false);
        if (surface === "membro") {
          const parsed = parseMyAgenda(agendaBody);
          if (parsed.personId !== me.personId) {
            throw new Error("Formato inesperado: a agenda não é da pessoa autenticada.");
          }
          setAgenda(parsed.assignments);
          setRosters([]);
          setToken(stored);
          setUser(me);
          setPhase("ready");
          return;
        }
        const ministryBody = await apiGet<unknown>("/ministries", stored);
        if (cancelled) return;
        const parsedMinistries = parseMinistryList(ministryBody);
        const selected = pickSurfaceMinistry(parsedMinistries, surface);
        setMinistries(parsedMinistries);
        if (!selected) {
          setRosters([]);
          setToken(stored);
          setUser(me);
          setPhase("ready");
          return;
        }
        try {
          const rosterBody = await apiGet<unknown>(
            `/rosters/by-ministry/${encodeURIComponent(selected.id)}`,
            stored,
          );
          if (cancelled) return;
          const parsedRosters = parseRosterList(rosterBody);
          if (parsedRosters.some((roster) => roster.ministryId !== selected.id)) {
            throw new Error("Formato inesperado: a resposta trouxe escala de outro ministério.");
          }
          const scope = parseRosterScope(rosterBody, selected.id);
          setRosters(parsedRosters);
          setModules(scope.modules);
          setManageMonth(scope.manageRosterMonth);
          if (!scope.manageRosterMonth) setMonthOpen(false);
        } catch (error) {
          if (error instanceof ApiRequestError && error.status === 403) {
            if (cancelled) return;
            setRosters([]);
            setModules([]);
            setManageMonth(false);
            setMonthOpen(false);
            setScopeDenied(true);
            setToken(stored);
            setUser(me);
            setPhase("ready");
            return;
          }
          throw error;
        }
        setToken(stored);
        setUser(me);
        setPhase("ready");
      } catch (error) {
        if (!cancelled) {
          setNotice(servingError(error));
          setPhase(current => current === "ready" ? "ready" : "error");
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
  const ministry =
    surface === "membro" ? null : pickSurfaceMinistry(ministries, surface);
  const visibleRosters = ministry ? rostersForMinistry(rosters, ministry.id) : [];
  const blocks = useMemo(
    () => findSameDayBlocks(rosters),
    [rosters],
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
      {phase === "ready" && user && surface !== "membro" && scopeDenied && (
        <section className={styles.blocked} role="alert" data-scope="forbidden">
          <h2>Sem permissão neste ministério</h2>
          <p>Peça à Secretaria para verificar seu acesso.</p>
        </section>
      )}
      {phase === "ready" && user && (surface === "louvor" || surface === "atmosfera") && ministry && !scopeDenied && (
        <section className={styles.card} aria-label={`Mesa mensal de ${COPY[surface].title}`}>
          {manageMonth && (
            monthOpen
              ? <MonthlyRosterPreview
                  token={token}
                  ministryId={ministry.id}
                  modules={modules}
                  louvor={surface === "louvor"}
                  onRefresh={() => setReload(value => value + 1)}
                  onClose={() => setMonthOpen(false)}
                />
              : <button type="button" className={styles.primary} onClick={() => setMonthOpen(true)}>
                  Gerar escala do mês
                </button>
          )}
          <AppNavLink href={ministryHref(ministry.id, "escalas")}>
            Abrir mesa mensal de {COPY[surface].title}
          </AppNavLink>
        </section>
      )}
      {phase === "ready" && user && surface !== "membro" && !scopeDenied && (
        <MinistryRosterDesk
          surface={surface}
          ministry={ministry}
          rosters={visibleRosters}
          blocks={blocks}
          roles={roles}
          actorPersonId={user.personId}
          token={token}
          busy={busy}
          notice={notice}
          onCreate={({ title, serviceAtLocal }) => {
            if (!ministry) return;
            const serviceAt = churchLocalToISO(serviceAtLocal);
            if (!serviceAt) {
              setNotice("Informe data e horário válidos no fuso da congregação.");
              return;
            }
            void run(
              () =>
                apiPost("/rosters", token, {
                  title,
                  serviceAt,
                  ministryId: ministry.id,
                }),
              "Rascunho de escala criado.",
            );
          }}
          onAddSlot={(rosterId, roleLabel, requiresCouple) =>
            void run(
              () =>
                apiPost(`/rosters/${encodeURIComponent(rosterId)}/slots`, token, {
                  roleLabel,
                  requiresCouple,
                }),
              "Posição adicionada.",
            )
          }
          onAssign={(slotId, personId, partnerPersonId) =>
            void run(
              () =>
                apiPost(`/rosters/slots/${encodeURIComponent(slotId)}/assign`, token, {
                  personId,
                  ...(partnerPersonId ? { partnerPersonId } : {}),
                }),
              "Pessoa escalada. Aguardando confirmação.",
            )
          }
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
          onSubstitute={(assignmentId, personId) =>
            void run(
              () =>
                apiPost(`/rosters/assignments/${encodeURIComponent(assignmentId)}/substitute`, token, {
                  personId,
                }),
              "Substituição registrada. A pessoa pode confirmar em Minha escala.",
            )
          }
          onPublish={(rosterId) =>
            void run(
              () => apiPost(`/rosters/${encodeURIComponent(rosterId)}/publish`, token),
              "Escala publicada.",
            )
          }
          onClose={(rosterId) =>
            void run(
              () => apiPost(`/rosters/${encodeURIComponent(rosterId)}/close`, token),
              "Escala encerrada.",
            )
          }
        />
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
