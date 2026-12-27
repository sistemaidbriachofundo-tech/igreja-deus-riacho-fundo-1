import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
  UnprocessableEntityException,
} from "@nestjs/common";
import { canManageSpecificMinistry } from "@idbrf/shared";
import {
  cashPeriodError,
  ministryCashStatement,
  type MinistryCashEntryInput,
} from "./ministry-cash";
import type { AuthUser } from "../../auth/types/auth-user";
import { requireMinistryInPilot } from "../../common/ministry-access";
import { PilotService } from "../../pilot/pilot.service";
import { PrismaService } from "../../prisma/prisma.service";
import {
  MINISTRY_INTEREST_CONVERSION_BLOCKED,
  MINISTRY_INTEREST_NOT_IN_SCOPE,
  MINISTRY_INTEREST_WITHOUT_PERSON,
  MINISTRY_MEMBERSHIP_ALREADY_ACTIVE,
  MINISTRY_MEMBERSHIP_ALREADY_ENDED,
  MINISTRY_MEMBERSHIP_NOT_IN_SCOPE,
  MINISTRY_MEMBERSHIP_PERSIST_REJECTED,
  MINISTRY_MEMBERSHIP_READY,
  MINISTRY_MEMBERSHIP_SCHEMA_BLOCKED,
  MINISTRY_SCOPE_FORBIDDEN,
  PERSON_NOT_IN_MINISTRY_SCOPE,
} from "./ministry-membership.contract";
import { isFormalRole, type MembershipScope } from "./ministry-membership.model";
import type { MinistryMembershipRepository } from "./ministry-membership.repository";
import {
  assertRepositoryCompatible,
  PrismaMinistryMembershipRepository,
} from "./prisma-ministry-membership.repository";
import { MinistryTeamService, type TeamWrite } from "./ministry-team.service";
import { assertModuleFinance, linkedMembershipIds, loadRosterAccess } from "../../rosters/roster-module-runtime";

/**
 * Porta HTTP do vínculo formal.
 * Confere org/igreja/ministério antes de qualquer leitura.
 * Sem a tabela ministry_memberships, o escopo autorizado termina em 501.
 */
@Injectable()
export class MinistryMembershipGateService {
  private readonly team: MinistryTeamService;
  private readonly membershipRepository: MinistryMembershipRepository;

  constructor(
    private readonly prisma: PrismaService,
    private readonly pilot: PilotService,
    @Optional() @Inject("MINISTRY_MEMBERSHIP_REPOSITORY") repository?: MinistryMembershipRepository,
  ) {
    const store =
      repository ??
      new PrismaMinistryMembershipRepository(assertRepositoryCompatible(prisma));
    this.membershipRepository = store;
    this.team = new MinistryTeamService(store);
  }

  async readMemberships(actor: AuthUser, ministryId: string) {
    const ministry = await this.assertScope(actor, ministryId);
    const scope = { organizationId: ministry.organizationId, churchId: ministry.churchId, ministryId: ministry.id };
    const result = await this.team.read(scope);
    if (result.outcome === "schema_blocked") {
      this.blocked(MINISTRY_MEMBERSHIP_SCHEMA_BLOCKED, {
        dependency: "schema.prisma",
        issue: 97,
        members: null,
        message:
          "O cadastro formal de integrante ainda não tem tabela. Interesse de voluntariado não ocupa este lugar.",
      });
    }
    const access = await loadRosterAccess(this.prisma as never, actor, ministry, scope);
    const linked = access.scope === "modules" ? await linkedMembershipIds(this.prisma as never, access.moduleIds) : null;
    return {
      blocked: false,
      code: MINISTRY_MEMBERSHIP_READY,
      members: linked ? result.members?.filter(member => linked.has(member.id)) ?? null : result.members,
    };
  }

  async readPerson(actor: AuthUser, ministryId: string, membershipId: string) {
    const ministry = await this.assertScope(actor, ministryId);
    const scope = { organizationId: ministry.organizationId, churchId: ministry.churchId, ministryId: ministry.id };
    const member = await this.prisma.ministryMembership.findFirst({
      where: { ...scope, id: membershipId, endedAt: null, status: { not: "ENCERRADO" }, person: { organizationId: scope.organizationId } },
      select: { person: { select: { id: true, displayName: true, email: true, address: true } } },
    });
    if (!member) throw new NotFoundException("Integrante não encontrado na equipe autorizada.");
    const access = await loadRosterAccess(this.prisma as never, actor, ministry, scope);
    if (access.scope === "modules") {
      const linked = await linkedMembershipIds(this.prisma as never, access.moduleIds);
      if (linked && !linked.has(membershipId)) throw new NotFoundException("Integrante não encontrado na equipe autorizada.");
    }
    return { person: member.person };
  }

  async admit(actor: AuthUser, ministryId: string, personId: string, role: string) {
    const scope = await this.wholeMinistryScope(actor, ministryId);
    if (!personId?.trim() || !isFormalRole(role)) {
      throw new BadRequestException("personId e role formal são obrigatórios");
    }
    if (role === "LIDER") {
      const ministry = await requireMinistryInPilot(this.prisma, ministryId, scope, "notFound");
      if (ministry.leaderPersonId !== personId.trim()) {
        throw new ConflictException("Defina o responsável na seção Liderança da visão geral do ministério.");
      }
    }
    const result = await this.team.admit(scope, actor.userId, personId, role);
    const body = this.written(result, MINISTRY_MEMBERSHIP_SCHEMA_BLOCKED, {
      createdMembership: null,
      message:
        "Incluir integrante ainda não persiste. A tabela ministry_memberships não existe.",
    });
    if (!("createdMembership" in body)) {
      throw new ConflictException({
        code: MINISTRY_MEMBERSHIP_PERSIST_REJECTED,
        message: "O vínculo não foi gravado neste escopo.",
      });
    }
    return body;
  }

  /** Ajusta somente a função formal neste ministério; não altera cargo eclesiástico nem grants. */
  async updateMembershipRole(actor: AuthUser, ministryId: string, membershipId: string, role: string) {
    const scope = await this.wholeMinistryScope(actor, ministryId);
    if (!isFormalRole(role)) throw new BadRequestException("Função do ministério inválida.");
    const supervisor = actor.grants.some(grant =>
      (grant.roleCode === "PLATFORM_ADMIN" || grant.roleCode === "PASTOR") &&
      grant.organizationId === scope.organizationId &&
      (!grant.churchId || grant.churchId === scope.churchId));
    const current = await this.prisma.ministryMembership.findFirst({
      where: { id: membershipId, ...scope, status: "ATIVO", endedAt: null },
      select: { id: true, personId: true, role: true },
    });
    if (!current) throw new NotFoundException("Integrante ativo não encontrado neste ministério.");
    if (!supervisor && [role, current.role].some(value => value === "LIDER" || value === "COORDENADOR")) {
      throw new ForbiddenException("Apenas Administração ou Pastoral pode alterar vínculos de liderança.");
    }
    if (current.role === role) return { memberId: current.id, role, changed: false };
    if (current.role === "LIDER" || role === "LIDER") {
      const ministry = await requireMinistryInPilot(this.prisma, ministryId, scope, "notFound");
      if (ministry.leaderPersonId === current.personId ? role !== "LIDER" : role === "LIDER") {
        throw new ConflictException("Altere o responsável na seção Liderança da visão geral do ministério.");
      }
    }
    return this.prisma.$transaction(async tx => {
      const changed = await tx.ministryMembership.updateMany({
        where: { id: current.id, ...scope, status: "ATIVO", endedAt: null, role: current.role },
        data: { role },
      });
      if (!changed.count) throw new ConflictException("O vínculo mudou. Atualize a lista antes de tentar novamente.");
      await tx.auditLog.create({ data: {
        actorUserId: actor.userId, action: "ministry.membership.role.update",
        resourceType: "ministry_membership", resourceId: current.id,
        organizationId: scope.organizationId, churchId: scope.churchId,
        metadata: { ministryId, personId: current.personId, fromRole: current.role, toRole: role },
      } });
      return { memberId: current.id, role, changed: true };
    });
  }

  async convertInterest(actor: AuthUser, ministryId: string, volunteerInterestId: string) {
    const scope = await this.wholeMinistryScope(actor, ministryId);
    const interestId = volunteerInterestId?.trim();
    if (!interestId) {
      throw new BadRequestException("volunteerInterestId é obrigatório");
    }
    const result = await this.team.convert(scope, actor.userId, interestId);
    const body = this.written(result, MINISTRY_INTEREST_CONVERSION_BLOCKED, {
      volunteerInterestId: interestId,
      createdMembership: null,
      message:
        "Converter interesse em integrante é uma ação separada e ainda não persiste. A etapa do voluntariado não cria vínculo.",
    });
    if (!("createdMembership" in body)) {
      throw new ConflictException({
        code: MINISTRY_MEMBERSHIP_PERSIST_REJECTED,
        message: "O vínculo não foi gravado neste escopo.",
      });
    }
    return body;
  }

  async endMembership(actor: AuthUser, ministryId: string, membershipId: string) {
    const scope = await this.wholeMinistryScope(actor, ministryId);
    if (!membershipId?.trim()) {
      throw new BadRequestException("membershipId é obrigatório");
    }
    const ministry = await requireMinistryInPilot(this.prisma, ministryId, scope, "notFound");
    const ending = (await this.membershipRepository.probe()) === "ready"
      ? await this.membershipRepository.findById(scope, membershipId.trim())
      : null;
    if (ending && ending.status !== "ENCERRADO" && ministry.leaderPersonId === ending.personId) {
      throw new ConflictException("Altere ou remova o responsável na seção Liderança antes de encerrar este vínculo.");
    }
    const result = await this.team.end(scope, actor.userId, membershipId);
    if (result.outcome === "ended" && ending) {
      await this.prisma.$transaction(async tx => {
        const links = await tx.ministryRosterModuleLeader.findMany({
          where: { ...scope, personId: ending.personId },
          select: { id: true },
        });
        const grants = await tx.grant.findMany({
          where: {
            ministryId,
            role: { code: "LIDER_MINISTERIO" },
            user: { personId: ending.personId },
          },
          select: { id: true, userId: true },
        });
        if (!links.length && !grants.length) return;
        await tx.ministryRosterModuleLeader.deleteMany({ where: { ...scope, personId: ending.personId } });
        if (grants.length) await tx.grant.deleteMany({ where: { id: { in: grants.map(grant => grant.id) } } });

        const user = await tx.user.findUnique({
          where: { personId: ending.personId },
          select: { id: true, grants: { select: { organizationId: true, churchId: true } } },
        });
        if (user) {
          const church = { organizationId: scope.organizationId, churchId: scope.churchId };
          const remaining = user.grants.some(grant =>
            (!grant.organizationId || grant.organizationId === church.organizationId) &&
            (!grant.churchId || grant.churchId === church.churchId));
          const leads = await tx.ministry.count({ where: { ...church, leaderPersonId: ending.personId } });
          if (!remaining && !leads) {
            const member = await tx.role.findUnique({ where: { code: "MEMBRO" }, select: { id: true } });
            if (member) await tx.grant.create({ data: { ...church, userId: user.id, roleId: member.id } });
          }
          await tx.authSession.updateMany({
            where: { userId: user.id, revokedAt: null },
            data: { status: "REVOKED", revokedAt: new Date(), revokeReason: "ROLE_CHANGED" },
          });
        }
      });
    }
    const body = this.written(result, MINISTRY_MEMBERSHIP_SCHEMA_BLOCKED, {
      member: null,
      message: "Encerrar vínculo ainda não persiste. A tabela ministry_memberships não existe.",
    });
    if (!("member" in body)) {
      throw new ConflictException({
        code: MINISTRY_MEMBERSHIP_PERSIST_REJECTED,
        message: "O vínculo não foi gravado neste escopo.",
      });
    }
    return body;
  }

  async readAgenda(actor: AuthUser, ministryId: string) {
    const ministry = await this.assertScope(actor, ministryId);
    const access = await loadRosterAccess(this.prisma as never, actor, ministry, {
      organizationId: ministry.organizationId, churchId: ministry.churchId,
    });
    if (access.scope === "modules") {
      throw new ForbiddenException("A agenda do ministério é reservada à liderança do ministério.");
    }
    const items = await this.prisma.portalEvent.findMany({
      where: {
        organizationId: ministry.organizationId,
        churchId: ministry.churchId,
        ministryId: ministry.id,
      },
      orderBy: [{ startsAt: "asc" }, { id: "asc" }],
      select: { id: true, name: true, ministryId: true, startsAt: true, status: true, locationText: true },
    });
    return { blocked: false, scheduleText: ministry.scheduleText, items };
  }

  async readRequests(actor: AuthUser, ministryId: string) {
    const scope = await this.wholeMinistryScope(actor, ministryId);
    const requests = await this.prisma.volunteerInterest.findMany({
      where: scope,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: { id: true, displayName: true, stage: true, status: true },
    });
    return { blocked: false, requests };
  }

  async readCostCenterBalance(actor: AuthUser, ministryId: string) {
    const statement = await this.readFinancialStatement(actor, ministryId);
    return {
      ministryId: statement.ministryId,
      currency: statement.currency,
      configured: statement.configured,
      balanceCents: statement.balanceCents,
      incomeCents: statement.incomeCents,
      expenseCents: statement.expenseCents,
      assetMovementCents: statement.assetMovementCents,
      scope: statement.scope,
    };
  }

  async readFinancialSummary(actor: AuthUser, ministryId: string, period: { from?: string; to?: string } = {}) {
    const statement = await this.readFinancialStatement(actor, ministryId, period);
    return {
      ministryId: statement.ministryId,
      currency: statement.currency,
      configured: statement.configured,
      balanceCents: statement.balanceCents,
      incomeCents: statement.incomeCents,
      expenseCents: statement.expenseCents,
      entryCount: statement.entryCount,
    };
  }

  async readFinancialEntries(actor: AuthUser, ministryId: string, period: { from?: string; to?: string } = {}) {
    return this.readFinancialStatement(actor, ministryId, period);
  }

  private async readFinancialStatement(
    actor: AuthUser,
    ministryId: string,
    period: { from?: string; to?: string } = {},
  ) {
    const from = period.from?.trim() || undefined;
    const to = period.to?.trim() || undefined;
    const periodError = cashPeriodError(from, to);
    if (periodError) throw new BadRequestException(periodError);
    const ministry = await this.assertCashScope(actor, ministryId);
    const pilot = await this.pilot.getPilotChurch();
    await assertModuleFinance(this.prisma as never, actor, ministry, pilot);
    const found = await this.prisma.costCenter.findMany({
      where: {
        organizationId: ministry.organizationId,
        churchId: ministry.churchId,
        OR: [
          { code: `MIN:${ministry.id}` },
          { code: { equals: ministry.slug, mode: "insensitive" } },
        ],
      },
      select: { id: true, code: true },
    });
    const centers = Array.isArray(found) ? found : [];
    const header = { ministryId: ministry.id, currency: "BRL" as const };
    if (centers.length === 0) {
      return {
        ...header,
        configured: false,
        balanceCents: null,
        incomeCents: null,
        expenseCents: null,
        assetMovementCents: null,
        entryCount: null,
        entries: [],
        scope: null,
      };
    }
    const rows = await this.prisma.ledgerEntry.findMany({
      where: {
        organizationId: ministry.organizationId,
        churchId: ministry.churchId,
        status: "APPROVED",
        costCenterId: { in: centers.map((center) => center.id) },
      },
      orderBy: [{ entryDate: "asc" }, { id: "asc" }],
      select: {
        id: true,
        status: true,
        entryDate: true,
        description: true,
        competenceYear: true,
        competenceMonth: true,
        reversalOfEntryId: true,
        costCenterId: true,
        lines: {
          select: {
            side: true,
            amountCents: true,
            account: { select: { type: true, code: true } },
          },
        },
      },
    });
    let statement;
    try {
      statement = ministryCashStatement({
        ministry,
        centers,
        entries: rows.map((row) => toCashEntry(row)),
        allowDemonstrationCash: process.env.IDBRF_RUNTIME_STAGE === "qa",
        from,
        to,
      });
    } catch (error) {
      if (error instanceof Error && error.message === "MINISTRY_CASH_LINE_INVALID") {
        throw new ConflictException({
          code: "MINISTRY_CASH_LINE_INVALID",
          message: "Há um lançamento com valor inválido. O saldo não foi calculado.",
        });
      }
      throw error;
    }
    return { ...header, ...statement };
  }

  private async scope(actor: AuthUser, ministryId: string): Promise<MembershipScope> {
    const ministry = await this.assertScope(actor, ministryId);
    return {
      organizationId: ministry.organizationId,
      churchId: ministry.churchId,
      ministryId: ministry.id,
    };
  }

  private async wholeMinistryScope(actor: AuthUser, ministryId: string): Promise<MembershipScope> {
    const ministry = await this.assertScope(actor, ministryId);
    const scope = { organizationId: ministry.organizationId, churchId: ministry.churchId, ministryId: ministry.id };
    const access = await loadRosterAccess(this.prisma as never, actor, ministry, {
      organizationId: ministry.organizationId, churchId: ministry.churchId,
    });
    if (access.scope === "modules") {
      throw new ForbiddenException({
        code: "ROSTER_MODULE_FORBIDDEN",
        message: "Seu acesso é restrito ao módulo. Gerencie a equipe na página do módulo.",
      });
    }
    return scope;
  }

  private async assertCashScope(actor: AuthUser, ministryId: string) {
    const pilot = await this.pilot.getPilotChurch();
    const ministry = await requireMinistryInPilot(this.prisma, ministryId, pilot, "notFound");
    const inChurch = (grant: AuthUser["grants"][number]) =>
      (!grant.organizationId || grant.organizationId === pilot.organizationId) &&
      (!grant.churchId || grant.churchId === pilot.churchId);
    const allowed = actor.grants.some((grant) =>
      inChurch(grant) && (
        grant.roleCode === "TESOURARIA" ||
        grant.roleCode === "PLATFORM_ADMIN" ||
        (grant.roleCode === "LIDER_MINISTERIO" && grant.ministryId === ministry.id)
      ),
    ) || (
      actor.personId === ministry.leaderPersonId &&
      actor.grants.some((grant) => inChurch(grant) && grant.roleCode === "LIDER_MINISTERIO")
    );
    if (!allowed) {
      throw new ForbiddenException({
        statusCode: 403,
        error: "Forbidden",
        code: MINISTRY_SCOPE_FORBIDDEN,
        message: "Líder só visualiza o caixa do ministério autorizado.",
      });
    }
    return ministry;
  }

  private async assertScope(actor: AuthUser, ministryId: string) {
    const pilot = await this.pilot.getPilotChurch();
    const ministry = await requireMinistryInPilot(
      this.prisma,
      ministryId,
      pilot,
      "notFound",
    );
    const allowed = canManageSpecificMinistry(actor.grants, actor.personId, {
      organizationId: pilot.organizationId,
      churchId: pilot.churchId,
      ministryId: ministry.id,
      leaderPersonId: ministry.leaderPersonId,
    });
    if (!allowed) {
      throw new ForbiddenException({
        statusCode: 403,
        error: "Forbidden",
        code: MINISTRY_SCOPE_FORBIDDEN,
        message: "Líder só visualiza dados do ministério autorizado.",
      });
    }
    return ministry;
  }

  private written(
    result: TeamWrite,
    blockedCode: string,
    blockedBody: Record<string, unknown>,
  ) {
    if (result.outcome === "schema_blocked") {
      this.blocked(blockedCode, {
        dependency: "schema.prisma",
        issue: 97,
        ...blockedBody,
      });
    }
    if (result.outcome === "created" || result.outcome === "reactivated") {
      return {
        blocked: false,
        code: result.outcome === "created" ? "MINISTRY_MEMBERSHIP_CREATED" : "MINISTRY_MEMBERSHIP_REACTIVATED",
        createdMembership: result.member,
        auditId: result.auditId,
      };
    }
    if (result.outcome === "ended") {
      return {
        blocked: false,
        code: "MINISTRY_MEMBERSHIP_ENDED",
        member: result.member,
        auditId: result.auditId,
      };
    }
    if (result.outcome === "conflict") {
      throw new ConflictException({
        code: MINISTRY_MEMBERSHIP_ALREADY_ACTIVE,
        message: "Esta pessoa já possui vínculo aberto neste ministério.",
      });
    }
    if (result.outcome === "already_ended") {
      throw new ConflictException({
        code: MINISTRY_MEMBERSHIP_ALREADY_ENDED,
        message: "Este vínculo já está encerrado.",
      });
    }
    if (result.outcome === "not_found") {
      throw new NotFoundException({
        code: MINISTRY_MEMBERSHIP_NOT_IN_SCOPE,
        message: "Vínculo não encontrado neste ministério.",
      });
    }
    if (result.outcome === "person_not_in_scope") {
      throw new NotFoundException({
        code: PERSON_NOT_IN_MINISTRY_SCOPE,
        message: "Pessoa não encontrada neste escopo.",
      });
    }
    if (result.outcome === "interest_not_found" || result.outcome === "interest_other_ministry") {
      throw new NotFoundException({
        code: MINISTRY_INTEREST_NOT_IN_SCOPE,
        createdMembership: null,
        message: "Interesse não encontrado neste ministério.",
      });
    }
    if (result.outcome === "interest_without_person") {
      throw new UnprocessableEntityException({
        code: MINISTRY_INTEREST_WITHOUT_PERSON,
        createdMembership: null,
        message:
          "O interesse não está ligado a uma pessoa deste escopo. Nenhum integrante foi criado.",
      });
    }
    if (result.outcome === "invalid_role") {
      throw new BadRequestException("personId e role formal são obrigatórios");
    }
    throw new ConflictException({
      code: MINISTRY_MEMBERSHIP_PERSIST_REJECTED,
      message: "O vínculo não foi gravado neste escopo.",
    });
  }

  private blocked(code: string, body: Record<string, unknown>): never {
    throw new HttpException(
      {
        statusCode: 501,
        error: "Not Implemented",
        code,
        blocked: true,
        ...body,
      },
      HttpStatus.NOT_IMPLEMENTED,
    );
  }
}

function toCashEntry(row: {
  id: string;
  status: string;
  entryDate: Date;
  description: string;
  competenceYear: number | null;
  competenceMonth: number | null;
  reversalOfEntryId: string | null;
  costCenterId: string | null;
  lines: Array<{
    side: string;
    amountCents: number;
    account: { type: string; code: string } | null;
  }>;
}): MinistryCashEntryInput {
  return {
    id: row.id,
    status: row.status,
    entryDate: row.entryDate,
    description: row.description,
    competenceYear: row.competenceYear,
    competenceMonth: row.competenceMonth,
    reversalOfEntryId: row.reversalOfEntryId,
    costCenterId: row.costCenterId,
    lines: row.lines.flatMap((line) => line.account && (line.side === "DEBIT" || line.side === "CREDIT")
      ? [{ side: line.side, amountCents: line.amountCents, accountType: line.account.type, accountCode: line.account.code }]
      : []),
  };
}
