import { ForbiddenException, Injectable } from "@nestjs/common";
import {
  canAccessChurch,
  canAccessPastoralCare,
  canAdministerMinistries,
  isPlatformAdminInOrg,
  ROLE_CODES,
  type IndicatorsSummaryDto,
} from "@idbrf/shared";
import type { AuthUser } from "../auth/types/auth-user";
import { PrismaService } from "../prisma/prisma.service";
import { PilotService } from "../pilot/pilot.service";
import { classifyMinistry, readOrganizationConfig } from "../church-organization/organization-config";
import { loadModuleRepresentation } from "../church-organization/module-representation";

/**
 * RF-029 — indicadores institucionais com agregações Prisma reais.
 * Sem métricas espirituais / scores de maturidade — só contagens operacionais.
 */
@Injectable()
export class IndicatorsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pilot: PilotService,
  ) {}

  async summary(
    actor: AuthUser,
    options?: { churchId?: string; scope?: string },
  ) {
    const pilot = await this.pilot.getPilotChurch();
    const organizationId = actor.organizationId ?? pilot.organizationId;
    const wantsOrgWide = options?.scope === "organization";

    if (wantsOrgWide) {
      if (!isPlatformAdminInOrg(actor.grants, organizationId)) {
        throw new ForbiddenException(
          "Indicadores org-wide exigem PLATFORM_ADMIN",
        );
      }
      return this.buildSummary(actor, organizationId, null);
    }

    const churchId =
      options?.churchId ?? actor.churchId ?? pilot.churchId;
    this.assertChurchAccess(actor, organizationId, churchId);
    return this.buildSummary(actor, organizationId, churchId);
  }

  async membership(actor: AuthUser, churchIdQuery?: string) {
    const pilot = await this.pilot.getPilotChurch();
    const organizationId = actor.organizationId ?? pilot.organizationId;
    const churchId = churchIdQuery ?? actor.churchId ?? pilot.churchId;
    this.assertChurchAccess(actor, organizationId, churchId);

    const grouped = await this.prisma.churchMembership.groupBy({
      by: ["status"],
      where: { organizationId, churchId },
      _count: { _all: true },
    });

    const byStatus: Record<string, number> = {};
    for (const row of grouped) {
      byStatus[row.status] = row._count._all;
    }

    return {
      stub: false as const,
      spiritualScoreExcluded: true as const,
      organizationId,
      churchId,
      generatedAt: new Date().toISOString(),
      byStatus,
    };
  }

  private async buildSummary(
    actor: AuthUser,
    organizationId: string,
    churchId: string | null,
  ): Promise<IndicatorsSummaryDto> {
    const churchFilter = churchId ? { churchId } : {};
    const rosterWhere = {
      organizationId,
      ...churchFilter,
      ...(await this.leaderRosterMinistry(actor, organizationId, churchId)),
    };
    const now = new Date();
    const includePastoralOpen = this.canReadPastoralOpen(
      actor,
      organizationId,
      churchId,
    );

    const visitorWhere = {
      organizationId,
      kind: "VISITOR" as const,
      status: "ACTIVE" as const,
      ...(churchId ? { homeChurchId: churchId } : {}),
    };

    const [
      membershipsActive,
      membershipsPending,
      visitorsActive,
      admissionsOpen,
      transfersOpen,
      pastoralOpen,
      ministriesTotal,
      ministriesPublished,
      eventsPublished,
      eventsPublishedUpcoming,
      rostersDraft,
      rostersPublished,
      rosterAssignmentsPending,
    ] = await Promise.all([
      this.prisma.churchMembership.count({
        where: {
          organizationId,
          ...churchFilter,
          status: "ACTIVE",
        },
      }),
      this.prisma.churchMembership.count({
        where: {
          organizationId,
          ...churchFilter,
          status: "PENDING_ADMISSION",
        },
      }),
      this.prisma.person.count({ where: visitorWhere }),
      this.prisma.admissionProtocol.count({
        where: {
          organizationId,
          ...churchFilter,
          status: {
            in: [
              "DRAFT",
              "AWAITING_DOCUMENTS",
              "AWAITING_SECRETARIA",
              "AWAITING_PASTOR",
            ],
          },
        },
      }),
      this.prisma.membershipTransfer.count({
        where: {
          organizationId,
          status: {
            in: ["DRAFT", "AWAITING_ORIGIN", "AWAITING_DESTINATION"],
          },
          ...(churchId
            ? {
                OR: [{ fromChurchId: churchId }, { toChurchId: churchId }],
              }
            : {}),
        },
      }),
      includePastoralOpen
        ? this.prisma.pastoralCase.count({
            where: {
              organizationId,
              ...churchFilter,
              status: { in: ["OPEN", "IN_PROGRESS"] },
            },
          })
        : Promise.resolve(undefined),
      this.countListedMinistries(organizationId, churchId, { not: "ARCHIVED" }),
      this.countListedMinistries(organizationId, churchId, "PUBLISHED"),
      this.prisma.portalEvent.count({
        where: {
          organizationId,
          ...churchFilter,
          status: "PUBLISHED",
        },
      }),
      this.prisma.portalEvent.count({
        where: {
          organizationId,
          ...churchFilter,
          status: "PUBLISHED",
          startsAt: { gte: now },
        },
      }),
      this.prisma.roster.count({
        where: { ...rosterWhere, status: "DRAFT" },
      }),
      this.prisma.roster.count({
        where: { ...rosterWhere, status: "PUBLISHED" },
      }),
      this.prisma.rosterAssignment.count({
        where: {
          status: "PENDING",
          slot: { roster: rosterWhere },
        },
      }),
    ]);

    return {
      stub: false as const,
      spiritualScoreExcluded: true as const,
      organizationId,
      churchId,
      scope: churchId ? ("church" as const) : ("organization" as const),
      generatedAt: new Date().toISOString(),
      counts: {
        membershipsActive,
        membershipsPending,
        visitorsActive,
        admissionsOpen,
        transfersOpen,
        ...(pastoralOpen === undefined ? {} : { pastoralOpen }),
        ministriesTotal,
        ministriesPublished,
        eventsPublished,
        eventsPublishedUpcoming,
        rostersDraft,
        rostersPublished,
        rosterAssignmentsPending,
      },
      redacted: pastoralOpen === undefined ? ["pastoralOpen"] : [],
    };
  }

  /**
   * Contagem de casos abertos segue o contrato já integrado de cuidado
   * pastoral: só PASTOR na congregação. PLATFORM_ADMIN, secretaria, líder,
   * tesouraria, editor, membro e visitante não leem. Escopo de organização
   * não tem célula pastoral — o agregado org-wide fica de fora.
   */
  private canReadPastoralOpen(
    actor: AuthUser,
    organizationId: string,
    churchId: string | null,
  ): boolean {
    if (!churchId) {
      return false;
    }
    return canAccessPastoralCare(actor.grants, { organizationId, churchId });
  }

  /**
   * Líder de um ministério não herda a fila de confirmações da congregação.
   * Secretaria, pastor e administração continuam no total da igreja.
   * Sem ministryId no grant, a consulta usa o líder cadastrado; se não houver,
   * a fila dos outros ministérios permanece fechada.
   */
  private async countListedMinistries(
    organizationId: string,
    churchId: string | null,
    publishStatus: "PUBLISHED" | { not: "ARCHIVED" },
  ) {
    const where = {
      organizationId,
      ...(churchId ? { churchId } : {}),
      publishStatus,
    };
    const modules = (this.prisma as { ministryRosterModule?: { findMany?: unknown } }).ministryRosterModule;
    if (!churchId || !modules?.findMany || !this.prisma.ministry.findMany) {
      return this.prisma.ministry.count({ where });
    }
    const rows = await this.prisma.ministry.findMany({
      where,
      select: { id: true, name: true, slug: true },
    });
    const scope = { organizationId, churchId };
    const { config } = await readOrganizationConfig(this.prisma, scope);
    const structure = await loadModuleRepresentation(this.prisma, scope, config);
    return rows.filter(row => classifyMinistry(config, row).kind === "MINISTRY" && !structure.represented.has(row.id)).length;
  }

  private async leaderRosterMinistry(
    actor: AuthUser,
    organizationId: string,
    churchId: string | null,
  ): Promise<{ ministryId: { in: string[] } } | Record<string, never>> {
    if (!churchId) return {};
    if (canAdministerMinistries(actor.grants, { organizationId, churchId })) return {};
    const leads = actor.grants.some((grant) => grant.roleCode === ROLE_CODES.LIDER_MINISTERIO);
    if (!leads) return {};
    const ids = actor.grants
      .filter((grant) => grant.roleCode === ROLE_CODES.LIDER_MINISTERIO
        && grant.ministryId
        && (!grant.organizationId || grant.organizationId === organizationId)
        && (!grant.churchId || grant.churchId === churchId))
      .map((grant) => grant.ministryId as string);
    if (ids.length === 0 && actor.personId) {
      const led = await this.prisma.ministry.findMany({
        where: { organizationId, churchId, leaderPersonId: actor.personId },
        select: { id: true },
      });
      ids.push(...led.map((row) => row.id));
    }
    return { ministryId: { in: [...new Set(ids)] } };
  }

  private assertChurchAccess(
    actor: AuthUser,
    organizationId: string,
    churchId: string,
  ) {
    if (!canAccessChurch(actor.grants, { organizationId, churchId })) {
      throw new ForbiddenException(
        "Sem grant para indicadores nesta congregação",
      );
    }
  }
}
