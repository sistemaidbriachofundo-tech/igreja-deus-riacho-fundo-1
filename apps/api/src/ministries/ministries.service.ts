import { randomUUID } from "node:crypto";
import { riachoWeeklyWindowToUtc, utcWeeklyWindowsToRiachoLocal } from "../rosters/preview-domain/timezone-availability";
import { renderRosterPdf } from "../rosters/roster-pdf";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import {
  canAdministerMinistries,
  canLeadMinistry,
  canManageSpecificMinistry,
  displayRosterTitle,
  LOUVOR_QUALIFICATION_LABELS,
  louvorMinistrySlug,
  ROLE_CODES,
  hasAccess,
} from "@idbrf/shared";
import type { Prisma } from "@prisma/client";
import type { AuthUser } from "../auth/types/auth-user";
import {
  ChannelsService,
  type RosterAlertKind,
} from "../channels/channels.service";
import { PrismaService } from "../prisma/prisma.service";
import { PilotService } from "../pilot/pilot.service";
import { assertDistinctRosterPartners, assertNoRosterDayConflict, writeRosterAssignment } from "../rosters/roster-assignment-transaction";
import { churchDayKey, churchMonthRange } from "../rosters/church-day";

import { assertOpenModuleSlot, assertSlotEligibility, CULT_TYPES, cultTypeAt, readModuleRules, readPositionLocation, type CultType, type PositionLocation } from "../rosters/roster-operating-rules";
import { canonicalModuleKey, canonicalModuleName, effectiveCultCapacities, resolveRosterAccess, rosterInScope, rulesWithCultCapacity } from "../rosters/roster-module-policy";
import { appendParticipantResponse, applyCapacity, assertCanManageRosterMonth, canManageRosterMonth, loadRosterAccess, assertRosterModuleAllowed, patchMembershipModules, positionsForModule, publishAssignmentNotices, syncExplicitLinks } from "../rosters/roster-module-runtime";
import { createRosterMemberInvitation, listRosterMemberInvitations, searchRosterInvitationPeople } from "../rosters/roster-team";
import { leadershipPersonWhere, lockMinistryLeadership, syncMinistryLeadership } from "./ministry-leadership";
import { classifyMinistry, defaultSystemFunction, readOrganizationConfig } from "../church-organization/organization-config";
import { hierarchyName, loadModuleRepresentation } from "../church-organization/module-representation";

export type LeadershipPublicEntry = {
  displayName: string;
  roleTitle: string;
};

export type MinistryProfileInput = {
  name?: string;
  slug?: string;
  leaderPersonId?: string | null;
  description?: string | null;
  coverImageUrl?: string | null;
  galleryUrls?: string[];
  scheduleText?: string | null;
  leadershipPublic?: LeadershipPublicEntry[] | null;
  participationInfo?: string | null;
  visibility?: "PUBLIC" | "INTERNAL";
  publishStatus?: "DRAFT" | "PUBLISHED" | "ARCHIVED";
};

function eventRosterPeople(scope: { organizationId: string; churchId: string; ministryId: string | null }): Prisma.PersonWhereInput {
  return {
    organizationId: scope.organizationId,
    status: "ACTIVE",
    ...(scope.ministryId
      ? { ministryMemberships: { some: { churchId: scope.churchId, ministryId: scope.ministryId, status: "ATIVO" } } }
      : { memberships: { some: { churchId: scope.churchId, status: "ACTIVE" } } }),
  };
}

@Injectable()
export class MinistriesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pilot: PilotService,
    @Optional() private readonly channels?: ChannelsService,
  ) {}

  async createMinistry(
    actor: AuthUser,
    input: { name: string; slug: string; leaderPersonId?: string },
  ) {
    const pilot = await this.pilot.getPilotChurch();
    this.assertAdminister(actor, pilot.organizationId, pilot.churchId);

    const name = input.name?.trim();
    const slug = input.slug?.trim().toLowerCase();
    if (!name || !slug) {
      throw new BadRequestException("name e slug são obrigatórios");
    }
    if (defaultSystemFunction({ name, slug })) {
      throw new BadRequestException({
        code: "MINISTRY_RESERVED_FOR_SYSTEM_FUNCTION",
        message: "Esta atividade é uma função do sistema. Configure os responsáveis em Gestão do Sistema.",
      });
    }
    const structure = await loadModuleRepresentation(this.prisma, pilot);
    const moduleName = hierarchyName(name) || hierarchyName(slug);
    if (structure.modules.some(module => hierarchyName(module.name) === moduleName)) {
      throw new BadRequestException({
        code: "MINISTRY_RESERVED_FOR_MODULE",
        message: "Esta atividade já é um módulo de ministério. Abra o módulo dentro do ministério correspondente.",
      });
    }

    if (input.leaderPersonId) {
      await this.requirePerson(input.leaderPersonId, pilot.organizationId);
    }

    return this.prisma.$transaction(async (tx) => {
      const ministry = await tx.ministry.create({
        data: {
          organizationId: pilot.organizationId,
          churchId: pilot.churchId,
          name,
          slug,
          leaderPersonId: input.leaderPersonId ?? null,
          visibility: "INTERNAL",
          publishStatus: "DRAFT",
        },
      });
      if (ministry.leaderPersonId) {
        await syncMinistryLeadership(tx, actor, ministry, null, ministry.leaderPersonId);
      }
      await tx.auditLog.create({
        data: {
          actorUserId: actor.userId,
          action: "ministry.create",
          resourceType: "ministry",
          resourceId: ministry.id,
          organizationId: pilot.organizationId,
          churchId: pilot.churchId,
          metadata: { name, slug },
        },
      });
      return this.toMinistryDto(ministry);
    });
  }

  async listMinistries(actor: AuthUser) {
    const pilot = await this.pilot.getPilotChurch();
    this.assertLead(actor, pilot.organizationId, pilot.churchId);

    const rows = await this.prisma.ministry.findMany({
      where: {
        organizationId: pilot.organizationId,
        churchId: pilot.churchId,
      },
      orderBy: { createdAt: "desc" },
    });

    const admin = canAdministerMinistries(actor.grants, {
      organizationId: pilot.organizationId,
      churchId: pilot.churchId,
    });
    const { config } = await readOrganizationConfig(this.prisma, pilot);
    const structure = await loadModuleRepresentation(this.prisma, pilot, config);
    const actualMinistries = rows.filter(row =>
      classifyMinistry(config, row).kind === "MINISTRY" && !structure.represented.has(row.id));
    const visible = admin
      ? actualMinistries
      : actualMinistries.filter((row) =>
          canManageSpecificMinistry(actor.grants, actor.personId, {
            organizationId: pilot.organizationId,
            churchId: pilot.churchId,
            ministryId: row.id,
            leaderPersonId: row.leaderPersonId,
          }),
        );

    const leaderIds = [...new Set(visible.flatMap(row => row.leaderPersonId ? [row.leaderPersonId] : []))];
    const leaders = leaderIds.length && this.prisma.person?.findMany
      ? await this.prisma.person.findMany({
          where: { id: { in: leaderIds }, organizationId: pilot.organizationId },
          select: { id: true, displayName: true },
        })
      : [];
    const leaderNames = new Map(leaders.map(person => [person.id, person.displayName]));
    return {
      churchId: pilot.churchId,
      ministries: visible.map((row) => ({
        ...this.toMinistryDto(row),
        rosterPattern: classifyMinistry(config, row).pattern,
        ...(row.leaderPersonId && leaderNames.has(row.leaderPersonId)
          ? { leaderName: leaderNames.get(row.leaderPersonId)! }
          : {}),
      })),
    };
  }

  async getMinistry(actor: AuthUser, ministryId: string) {
    const pilot = await this.pilot.getPilotChurch();
    const ministry = await this.requireMinistry(ministryId, pilot);
    this.assertManageMinistry(actor, ministry);
    const { config } = await readOrganizationConfig(this.prisma, pilot);
    const structure = await loadModuleRepresentation(this.prisma, pilot, config);
    const represented = structure.represented.get(ministry.id);
    if (represented && !canAdministerMinistries(actor.grants, pilot)) {
      throw new ForbiddenException(`${ministry.name} agora é o módulo ${represented.moduleName} de ${represented.ministryName}.`);
    }
    return { ...this.toMinistryDto(ministry), rosterPattern: classifyMinistry(config, ministry).pattern };
  }

  async patchMinistry(
    actor: AuthUser,
    ministryId: string,
    input: MinistryProfileInput,
    reconcileLeadership = false,
    expectedLeaderPersonId?: string | null,
  ) {
    const pilot = await this.pilot.getPilotChurch();
    const existing = await this.requireMinistry(ministryId, pilot);
    if (expectedLeaderPersonId !== undefined && existing.leaderPersonId !== expectedLeaderPersonId) {
      throw new ConflictException("A liderança mudou. Atualize o ministério e tente novamente.");
    }
    this.assertManageMinistry(actor, existing);
    if (existing.slug === "atmosfera") assertCanManageRosterMonth(actor, existing, pilot);
    else if ((await loadRosterAccess(this.prisma as never, actor, existing, pilot)).scope === "modules") {
      throw new ForbiddenException("O líder de módulo não altera o cadastro do ministério.");
    }

    const data: Record<string, unknown> = {};
    if (input.name !== undefined) {
      const name = input.name?.trim();
      if (!name) throw new BadRequestException("name inválido");
      data.name = name;
    }
    if (input.slug !== undefined) {
      if (!canAdministerMinistries(actor.grants, pilot)) {
        throw new ForbiddenException("Só secretaria/pastor pode alterar slug");
      }
      const slug = input.slug?.trim().toLowerCase();
      if (!slug) throw new BadRequestException("slug inválido");
      data.slug = slug;
    }
    if ((input.name !== undefined || input.slug !== undefined) &&
      defaultSystemFunction({ name: input.name?.trim() ?? existing.name, slug: input.slug?.trim().toLowerCase() ?? existing.slug }) &&
      !defaultSystemFunction(existing)) {
      throw new BadRequestException({
        code: "MINISTRY_RESERVED_FOR_SYSTEM_FUNCTION",
        message: "Esta atividade é uma função do sistema. Configure os responsáveis em Gestão do Sistema.",
      });
    }
    if (input.leaderPersonId !== undefined) {
      if (!canAdministerMinistries(actor.grants, pilot)) {
        throw new ForbiddenException(
          "Só secretaria/pastor pode alterar o líder titular",
        );
      }
      if (input.leaderPersonId) {
        await this.requirePerson(input.leaderPersonId, pilot.organizationId);
      }
      data.leaderPersonId = input.leaderPersonId || null;
    }
    if (input.description !== undefined) data.description = input.description;
    if (input.coverImageUrl !== undefined) {
      data.coverImageUrl = input.coverImageUrl;
    }
    if (input.galleryUrls !== undefined) {
      data.galleryUrls = sanitizeGallery(input.galleryUrls);
    }
    if (input.scheduleText !== undefined) data.scheduleText = input.scheduleText;
    if (input.leadershipPublic !== undefined) {
      data.leadershipPublic = sanitizeLeadership(input.leadershipPublic);
    }
    if (input.participationInfo !== undefined) {
      data.participationInfo = input.participationInfo;
    }
    if (input.visibility !== undefined) {
      if (!["PUBLIC", "INTERNAL"].includes(input.visibility)) {
        throw new BadRequestException("visibility inválida");
      }
      data.visibility = input.visibility;
    }
    if (input.publishStatus !== undefined) {
      this.applyPublishStatus(data, input.publishStatus, existing.publishStatus);
    }

    const syncLeadership = input.leaderPersonId !== undefined &&
      ((input.leaderPersonId || null) !== existing.leaderPersonId || reconcileLeadership);
    return this.prisma.$transaction(async (tx) => {
      let previousLeader = existing.leaderPersonId;
      if (syncLeadership) {
        const current = await lockMinistryLeadership(tx, ministryId, pilot);
        if (current.leaderPersonId !== existing.leaderPersonId) {
          throw new ConflictException("A liderança mudou. Atualize o ministério e tente novamente.");
        }
        previousLeader = current.leaderPersonId;
      }
      const ministry = await tx.ministry.update({
        where: { id: ministryId },
        data,
      });
      if (syncLeadership) {
        await syncMinistryLeadership(tx, actor, ministry, previousLeader, input.leaderPersonId || null);
      }
      await tx.auditLog.create({
        data: {
          actorUserId: actor.userId,
          action: "ministry.patch",
          resourceType: "ministry",
          resourceId: ministryId,
          organizationId: pilot.organizationId,
          churchId: pilot.churchId,
          metadata: { fields: Object.keys(data) },
        },
      });
      return this.toMinistryDto(ministry);
    });
  }

  async getMinistryLeadership(actor: AuthUser, ministryId: string, query = "") {
    const pilot = await this.pilot.getPilotChurch();
    const ministry = await this.requireMinistry(ministryId, pilot);
    this.assertManageMinistry(actor, ministry);
    if (typeof query !== "string" || query.length > 100) {
      throw new BadRequestException("Busca inválida.");
    }
    const scope = { organizationId: pilot.organizationId, churchId: pilot.churchId };
    const canEdit = canAdministerMinistries(actor.grants, scope);
    const [leader, modules, grants] = await Promise.all([
      ministry.leaderPersonId
        ? this.prisma.person.findFirst({
            where: { id: ministry.leaderPersonId, organizationId: scope.organizationId },
            select: { id: true, displayName: true, status: true, user: { select: { status: true, grants: { select: { role: { select: { code: true } } } } } } },
          })
        : Promise.resolve(null),
      this.prisma.ministryRosterModuleLeader.findMany({
        where: { ...scope, ministryId },
        select: { personId: true, moduleId: true, person: { select: { displayName: true } }, module: { select: { name: true } } },
      }),
      this.prisma.grant.findMany({
        where: { ministryId, role: { code: ROLE_CODES.LIDER_MINISTERIO } },
        select: { user: { select: { personId: true, person: { select: { displayName: true } } } } },
      }),
    ]);
    const modulePeople = new Set(modules.map(item => item.personId));
    const otherLeaders = grants
      .filter(grant => grant.user.personId !== ministry.leaderPersonId && !modulePeople.has(grant.user.personId))
      .map(grant => ({ id: grant.user.personId, displayName: grant.user.person.displayName }));
    const access = await loadRosterAccess(this.prisma as never, actor, ministry, scope);

    let people: Array<{ id: string; displayName: string; hasAccount: boolean }> = [];
    const q = query.trim();
    if (canEdit && q.length >= 2) {
      const found = await this.prisma.person.findMany({
        where: { AND: [leadershipPersonWhere(scope), { displayName: { contains: q, mode: "insensitive" } }] },
        orderBy: { displayName: "asc" },
        take: 20,
        select: { id: true, displayName: true, user: { select: { status: true } } },
      });
      people = found.map(person => ({
        id: person.id,
        displayName: person.displayName,
        hasAccount: person.user?.status === "ACTIVE",
      }));
    }

    return {
      leader: leader ? {
        id: leader.id,
        displayName: leader.displayName,
        access: leader.status !== "ACTIVE" || leader.user?.grants.some(grant => grant.role.code === "CONVIDADO")
          ? "BLOCKED"
          : leader.user?.status === "ACTIVE" ? "ACTIVE" : "NO_ACCOUNT",
      } : null,
      moduleLeaders: modules
        .filter(item => item.personId !== ministry.leaderPersonId && (access.scope === "ministry" || access.moduleIds.includes(item.moduleId)))
        .map(item => ({ personId: item.personId, displayName: item.person.displayName, moduleId: item.moduleId, moduleName: item.module.name })),
      legacyLeaders: canEdit && !ministry.leaderPersonId ? otherLeaders : [],
      blockedLeaders: canEdit && ministry.leaderPersonId ? otherLeaders : [],
      canEdit,
      people,
    };
  }

  async changeMinistryLeadership(
    actor: AuthUser,
    ministryId: string,
    leaderPersonId: string | null,
    expectedLeaderPersonId: string | null,
  ) {
    const pilot = await this.pilot.getPilotChurch();
    this.assertAdminister(actor, pilot.organizationId, pilot.churchId);
    const ministry = await this.requireMinistry(ministryId, pilot);
    if (ministry.leaderPersonId !== expectedLeaderPersonId) {
      throw new ConflictException("A liderança mudou. Atualize o ministério e tente novamente.");
    }
    await this.patchMinistry(actor, ministryId, { leaderPersonId }, true, expectedLeaderPersonId);
    return this.getMinistryLeadership(actor, ministryId);
  }

  async publishMinistry(actor: AuthUser, ministryId: string) {
    return this.patchMinistry(actor, ministryId, {
      publishStatus: "PUBLISHED",
      visibility: "PUBLIC",
    });
  }

  async archiveMinistry(actor: AuthUser, ministryId: string) {
    return this.patchMinistry(actor, ministryId, {
      publishStatus: "ARCHIVED",
    });
  }

  async searchRosterInvitationPeople(actor: AuthUser, ministryId: string, moduleId: string, query: string, limit?: string) {
    const pilot = await this.pilot.getPilotChurch();
    const parsed = limit === undefined || limit === "" ? 8 : Number(limit);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 8) throw new BadRequestException("O limite fica entre 1 e 8.");
    return searchRosterInvitationPeople(this.prisma, actor, pilot, ministryId, moduleId, query, parsed);
  }

  async listRosterMemberInvitations(actor: AuthUser, ministryId: string) {
    const pilot = await this.pilot.getPilotChurch();
    return listRosterMemberInvitations(this.prisma, actor, pilot, ministryId);
  }

  async createRosterMemberInvitation(actor: AuthUser, ministryId: string, input: { personId: string; moduleId: string }) {
    const pilot = await this.pilot.getPilotChurch();
    return createRosterMemberInvitation(this.prisma, actor, pilot, ministryId, input);
  }

  async saveRosterModule(actor: AuthUser, ministryId: string, input: string, moduleId?: string) {
    const pilot = await this.pilot.getPilotChurch();
    const ministry = await this.requireMinistry(ministryId, pilot);
    this.assertManageMinistry(actor, ministry);
    if (ministry.slug === "atmosfera") {
      if (moduleId) await assertRosterModuleAllowed(this.prisma as never, actor, ministry, moduleId, pilot);
      else assertCanManageRosterMonth(actor, ministry, pilot);
    } else if (moduleId) {
      await assertRosterModuleAllowed(this.prisma as never, actor, ministry, moduleId, pilot);
    } else if ((await loadRosterAccess(this.prisma as never, actor, ministry, pilot)).scope === "modules") {
      throw new ForbiddenException("O líder de módulo não cria módulos no ministério.");
    }
    const name = input.trim().replace(/\s+/g, " ");
    if (!name || name.length > 100) throw new BadRequestException("Informe um nome de módulo com até 100 caracteres.");
    const nameKey = canonicalModuleKey(name);
    const display = canonicalModuleName(nameKey) ?? name;
    const select = { id: true, name: true } as const;

    try {
      return await this.prisma.$transaction(async (tx) => {
        const current = await tx.ministryRosterModule.findUnique({ where: { ministryId_nameKey: { ministryId, nameKey } }, select: { id: true, name: true } });
        if (!moduleId && current) {
          return current.name === display ? current : tx.ministryRosterModule.update({ where: { id: current.id }, data: { name: display }, select });
        }
        if (moduleId && current && current.id !== moduleId) throw new ConflictException("Já existe um módulo com esse nome neste ministério.");
        const module = moduleId
          ? await tx.ministryRosterModule.update({ where: { id: moduleId, ministryId }, data: { name: display, nameKey }, select })
          : await tx.ministryRosterModule.create({ data: { ministryId, name: display, nameKey }, select });
        await tx.auditLog.create({ data: {
          actorUserId: actor.userId,
          action: moduleId ? "ministry.roster_module.rename" : "ministry.roster_module.create",
          resourceType: "ministry_roster_module", resourceId: module.id,
          organizationId: pilot.organizationId, churchId: pilot.churchId, metadata: { ministryId },
        } });
        return module;
      });
    } catch (error) {
      if (error && typeof error === "object" && "code" in error) {
        if (error.code === "P2002") throw new ConflictException("Já existe um módulo com esse nome neste ministério.");
        if (error.code === "P2025") throw new NotFoundException("Módulo não encontrado neste ministério.");
      }
      throw error;
    }
  }

  async moduleCapacity(actor: AuthUser, ministryId: string, moduleId: string) {
    const pilot = await this.pilot.getPilotChurch();
    const ministry = await this.requireMinistry(ministryId, pilot);
    await assertRosterModuleAllowed(this.prisma as never, actor, ministry, moduleId, pilot);
    const module = await this.prisma.ministryRosterModule.findFirst({ where: { id: moduleId, ministryId }, select: { id: true, name: true, rules: true } });
    if (!module) throw new NotFoundException("Módulo não encontrado neste ministério.");
    return { capacities: effectiveCultCapacities(module.name, module.rules) };
  }

  async updateModuleCapacity(actor: AuthUser, ministryId: string, moduleId: string, cultType: CultType, count: number) {
    if (!CULT_TYPES.includes(cultType) || !Number.isInteger(count) || count < 0 || count > 30) {
      throw new BadRequestException("Informe um tipo de culto e uma quantidade entre 0 e 30.");
    }
    const pilot = await this.pilot.getPilotChurch();
    const ministry = await this.requireMinistry(ministryId, pilot);
    await assertRosterModuleAllowed(this.prisma as never, actor, ministry, moduleId, pilot);
    return this.prisma.$transaction(async tx => {
      const module = await tx.ministryRosterModule.findFirst({ where: { id: moduleId, ministryId }, select: { id: true, name: true, rules: true } });
      if (!module) throw new NotFoundException("Módulo não encontrado neste ministério.");
      const rules = rulesWithCultCapacity(module.name, module.rules, cultType, count);
      await tx.ministryRosterModule.update({ where: { id: module.id }, data: { rules: rules as never } });
      await tx.auditLog.create({ data: {
        actorUserId: actor.userId, action: "ministry.roster_module.capacity", resourceType: "ministry_roster_module", resourceId: moduleId,
        organizationId: pilot.organizationId, churchId: pilot.churchId, metadata: { ministryId, cultType, count },
      } });
      return { capacities: effectiveCultCapacities(module.name, rules) };
    });
  }

  async saveRosterModuleRules(actor: AuthUser, ministryId: string, moduleId: string, input: unknown) {
    const pilot = await this.pilot.getPilotChurch();
    const ministry = await this.requireMinistry(ministryId, pilot);
    this.assertManageMinistry(actor, ministry);
    await assertRosterModuleAllowed(this.prisma as never, actor, ministry, moduleId, pilot);
    const rules = readModuleRules(input);
    const ids = [...new Set([...(rules.volunteerIds ?? []), ...Object.values(rules.qualifications).flat(), ...rules.couples.flat()])];
    return this.prisma.$transaction(async tx => {
      if (ids.length && await tx.ministryMembership.count({ where: {
        ministryId, churchId: pilot.churchId, status: "ATIVO", personId: { in: ids }, person: { status: "ACTIVE" },
      } }) !== ids.length) throw new BadRequestException("Use somente integrantes ativos deste ministério.");
      const module = await tx.ministryRosterModule.updateMany({ where: { id: moduleId, ministryId }, data: { rules } });
      if (!module.count) throw new NotFoundException("Módulo não encontrado neste ministério.");
      await syncExplicitLinks(tx as never, { id: moduleId, ministryId, rules }, pilot);
      await tx.auditLog.create({ data: {
        actorUserId: actor.userId, action: "ministry.roster_module.rules", resourceType: "ministry_roster_module", resourceId: moduleId,
        organizationId: pilot.organizationId, churchId: pilot.churchId, metadata: { ministryId },
      } });
      return { id: moduleId, rules };
    });
  }

  private async requireRosterEvent(
    eventId: string,
    pilot: { organizationId: string; churchId: string },
    db: Pick<Prisma.TransactionClient, "portalEvent"> = this.prisma,
  ) {
    const event = await db.portalEvent.findFirst({ where: { ...pilot, id: eventId } });
    if (!event) throw new NotFoundException("Evento não encontrado.");
    return event;
  }

  private async resolveEventRosterMinistry(
    actor: AuthUser,
    event: { ministryId: string | null },
    pilot: { organizationId: string; churchId: string },
    requested?: string | null,
  ) {
    const asked = requested?.trim() || "";
    if (canAdministerMinistries(actor.grants, pilot)) {
      const ministryId = asked || event.ministryId || "";
      if (!ministryId) throw new BadRequestException("Informe o ministério da escala.");
      await this.requireMinistry(ministryId, pilot);
      return ministryId;
    }
    const granted = actor.grants
      .filter(grant => grant.roleCode === ROLE_CODES.LIDER_MINISTERIO &&
        grant.organizationId === pilot.organizationId &&
        grant.churchId === pilot.churchId &&
        Boolean(grant.ministryId))
      .map(grant => grant.ministryId as string);
    if (asked) {
      const ministry = await this.requireMinistry(asked, pilot);
      this.assertManageMinistry(actor, ministry);
      return ministry.id;
    }
    if (granted.length === 1) return granted[0];
    if (actor.personId) {
      const led = await this.prisma.ministry.findMany({
        where: { ...pilot, leaderPersonId: actor.personId },
        select: { id: true },
      });
      if (led.length === 1) return led[0].id;
    }
    throw new ForbiddenException({
      code: "EVENT_ROSTER_FORBIDDEN",
      message: "A escala deste evento fica no ministério autorizado.",
    });
  }

  async createEventRoster(actor: AuthUser, eventId: string, ministryId?: string) {
    const { organizationId, churchId } = await this.pilot.getPilotChurch();
    const scope = { organizationId, churchId };
    try {
      return await this.prisma.$transaction(async tx => {
        const event = await this.requireRosterEvent(eventId, scope, tx);
        const targetMinistryId = await this.resolveEventRosterMinistry(actor, event, scope, ministryId);
        if (event.status === "CANCELLED" || event.status === "ARCHIVED") {
          throw new ConflictException("Este evento está encerrado.");
        }
        const existing = await tx.roster.findFirst({
          where: { ...scope, portalEventId: event.id, ministryId: targetMinistryId },
        });
        if (existing) return this.toRosterDto(existing);
        const roster = await tx.roster.create({ data: {
          ...scope, portalEventId: event.id, ministryId: targetMinistryId,
          title: event.name, serviceAt: event.startsAt, serviceType: "special_event",
        } });
        await tx.auditLog.create({ data: {
          ...scope, actorUserId: actor.userId, action: "roster.event.create",
          resourceType: "roster", resourceId: roster.id, metadata: { eventId, ministryId: targetMinistryId },
        } });
        return this.toRosterDto(roster);
      }, { isolationLevel: "Serializable" });
    } catch (error) {
      if (error && typeof error === "object" && "code" in error && ["P2002", "P2034"].includes(String(error.code))) {
        const loaded = await this.listEventRoster(actor, eventId, ministryId);
        const own = loaded.rosters.find(roster => !ministryId || roster.ministryId === ministryId);
        if (own) return own;
        throw new ConflictException("O evento mudou. Atualize a tela e tente novamente.");
      }
      throw error;
    }
  }

  async listEventRoster(actor: AuthUser, eventId: string, ministryId?: string) {
    const { organizationId, churchId } = await this.pilot.getPilotChurch();
    const scope = { organizationId, churchId };
    const event = await this.requireRosterEvent(eventId, scope);
    const admin = canAdministerMinistries(actor.grants, scope);
    const target = ministryId?.trim()
      ? await this.resolveEventRosterMinistry(actor, event, scope, ministryId)
      : null;
    const leaderIds = admin ? [] : await this.leaderMinistryIds(actor, scope);
    if (!admin && !target && leaderIds.length === 0) {
      throw new ForbiddenException({
        code: "EVENT_ROSTER_FORBIDDEN",
        message: "A escala deste evento fica no ministério autorizado.",
      });
    }
    const rosters = await this.prisma.roster.findMany({
      where: {
        ...scope,
        portalEventId: event.id,
        ...(target ? { ministryId: target } : admin ? {} : { ministryId: { in: leaderIds } }),
      },
      orderBy: [{ ministryId: "asc" }, { id: "asc" }],
      include: {
        slots: {
          orderBy: { sortOrder: "asc" },
          include: {
            assignments: { include: {
              person: { select: { displayName: true } },
              partner: { select: { displayName: true } },
            } },
          },
        },
      },
    });
    const open = event.status !== "CANCELLED" && event.status !== "ARCHIVED";
    const createFor = target ?? (admin ? event.ministryId : leaderIds.length === 1 ? leaderIds[0] : null);
    return {
      canCreate: Boolean(createFor) && open && !rosters.some(roster => roster.ministryId === createFor),
      rosters: rosters.map(roster => this.presentEventRoster(roster)),
    };
  }

  async searchEventRosterPeople(actor: AuthUser, eventId: string, query: string, ministryId?: string) {
    const { organizationId, churchId } = await this.pilot.getPilotChurch();
    const scope = { organizationId, churchId };
    const event = await this.requireRosterEvent(eventId, scope);
    const targetMinistryId = await this.resolveEventRosterMinistry(actor, event, scope, ministryId);
    const term = typeof query === "string" ? query.trim().slice(0, 100) : "";
    if (term.length < 2) return { hits: [] };
    const people = await this.prisma.person.findMany({
      where: {
        ...eventRosterPeople({ organizationId, churchId, ministryId: targetMinistryId }),
        displayName: { contains: term, mode: "insensitive" },
      },
      select: { id: true, displayName: true },
      orderBy: [{ displayName: "asc" }, { id: "asc" }],
      take: 8,
    });
    return { hits: people.map(person => ({ person })) };
  }

  private async leaderMinistryIds(
    actor: AuthUser,
    pilot: { organizationId: string; churchId: string },
  ) {
    const granted = actor.grants
      .filter(grant => grant.roleCode === ROLE_CODES.LIDER_MINISTERIO &&
        grant.organizationId === pilot.organizationId &&
        grant.churchId === pilot.churchId &&
        Boolean(grant.ministryId))
      .map(grant => grant.ministryId as string);
    if (granted.length || !actor.personId) return [...new Set(granted)];
    const led = await this.prisma.ministry.findMany({
      where: { ...pilot, leaderPersonId: actor.personId },
      select: { id: true },
    });
    return led.map(ministry => ministry.id);
  }

  private presentEventRoster(roster: {
    id: string;
    organizationId: string;
    churchId: string;
    ministryId: string | null;
    moduleId?: string | null;
    portalEventId?: string | null;
    title: string;
    serviceAt: Date;
    status: string;
    createdAt: Date;
    updatedAt: Date;
    slots: Array<PositionLocation & {
      id: string;
      rosterId: string;
      roleLabel: string;
      requiresCouple: boolean;
      sortOrder: number;
      assignments: Array<{
        person: { displayName: string };
        partner: { displayName: string } | null;
      } & Parameters<MinistriesService["toAssignmentDto"]>[0]>;
    }>;
  }) {
    return {
      ...this.toRosterDto(roster),
      slots: roster.slots.map(slot => ({
        ...this.toSlotDto(slot),
        assignments: slot.assignments.map(assignment => ({
          ...this.toAssignmentDto(assignment),
          personName: assignment.person.displayName,
          partnerName: assignment.partner?.displayName ?? null,
        })),
      })),
    };
  }

  private async assertEventRosterPeople(
    db: Pick<Prisma.TransactionClient, "person">,
    roster: { portalEventId?: string | null; organizationId: string; churchId: string; ministryId: string | null },
    ids: string[],
  ) {
    if (!roster.portalEventId) return;
    const count = await db.person.count({ where: { ...eventRosterPeople(roster), id: { in: ids } } });
    if (count !== ids.length) throw new BadRequestException("Selecione pessoas ativas na equipe deste evento.");
  }

  async createRoster(
    actor: AuthUser,
    input: { title: string; serviceAt: string; ministryId?: string; moduleId?: string; serviceType?: CultType },
  ) {
    const pilot = await this.pilot.getPilotChurch();

    const title = input.title?.trim();
    if (!title) {
      throw new BadRequestException("title é obrigatório");
    }
    const serviceAt = new Date(input.serviceAt);
    if (Number.isNaN(serviceAt.getTime())) {
      throw new BadRequestException("serviceAt inválido");
    }

    let louvor = false;
    if (input.ministryId) {
      const ministry = await this.requireMinistry(input.ministryId, pilot);
      louvor = louvorMinistrySlug(ministry.slug);
      this.assertManageMinistry(actor, ministry);
      await assertRosterModuleAllowed(this.prisma as never, actor, ministry, input.moduleId, pilot);
    } else {
      // Escala sem ministério pertence à gestão da igreja, nunca a um líder isolado.
      this.assertAdminister(actor, pilot.organizationId, pilot.churchId);
    }

    return this.prisma.$transaction(async (tx) => {
      const module = await this.assertRosterModule(tx, input.ministryId, input.moduleId);
      const type = input.serviceType ?? cultTypeAt(serviceAt);
      if (!CULT_TYPES.includes(type)) throw new BadRequestException("Tipo de culto inválido.");
      const slots = positionsForModule(module?.name, type, module?.rules, { louvor }).flatMap(position => Array.from({ length: position.count }, () => ({
        ...readPositionLocation(position), roleLabel: position.label, requiresCouple: position.couple, requiredQualification: position.qualification,
      })));
      const roster = await tx.roster.create({
        data: {
          organizationId: pilot.organizationId,
          churchId: pilot.churchId,
          ministryId: input.ministryId ?? null,
          ...(input.moduleId ? { moduleId: input.moduleId } : {}),
          ...(slots.length ? { slots: { create: slots.map((slot, sortOrder) => ({ ...slot, sortOrder })) } } : {}),
          title: displayRosterTitle(title),
          serviceAt,
          serviceType: type,
        },
      });
      await tx.auditLog.create({
        data: {
          actorUserId: actor.userId,
          action: "roster.create",
          resourceType: "roster",
          resourceId: roster.id,
          organizationId: pilot.organizationId,
          churchId: pilot.churchId,
          metadata: { title, serviceAt: serviceAt.toISOString() },
        },
      });
      return this.toRosterDto(roster);
    });
  }

  async editRoster(actor: AuthUser, rosterId: string, input: { title: string; serviceAt: string; moduleId?: string | null }) {
    const pilot = await this.pilot.getPilotChurch();
    const roster = await this.requireRoster(rosterId, pilot);
    await this.assertRosterScope(actor, roster, pilot);
    this.assertRosterNotClosed(roster);
    const title = input.title.trim();
    const serviceAt = new Date(input.serviceAt);
    if (!title || !Number.isFinite(serviceAt.getTime())) throw new BadRequestException("Informe título e horário válidos.");
    const published = roster.status === "PUBLISHED";
    const changed = +serviceAt !== +roster.serviceAt;
    const now = new Date();
    if (published && (serviceAt <= now || roster.serviceAt <= now)) throw new ConflictException("Informe um horário futuro para um culto que ainda vai acontecer.");
    if (published && input.moduleId !== undefined && input.moduleId !== roster.moduleId) {
      throw new ConflictException("O módulo fica definido após a publicação.");
    }
    if (input.moduleId !== undefined && input.moduleId !== roster.moduleId) {
      await this.enforceModule(actor, { ministryId: roster.ministryId, moduleId: input.moduleId }, pilot);
    }

    return writeRosterAssignment(this.prisma, async tx => {
      await this.assertRosterModule(tx, roster.ministryId, input.moduleId);
      if (changed && published) {
        const assignments = await tx.rosterAssignment.findMany({
          where: { slot: { rosterId }, status: { in: ["PENDING", "CONFIRMED"] } },
          select: { id: true, personId: true, partnerPersonId: true },
        });
        const people = [...new Set(assignments.flatMap(item => item.partnerPersonId ? [item.personId, item.partnerPersonId] : [item.personId]))];
        await this.assertPersonsSchedulable(pilot.churchId, serviceAt, people, tx);
        await assertNoRosterDayConflict(tx, {
          churchId: pilot.churchId, serviceAt, personIds: people, excludeRosterId: rosterId, conflictCode: "ROSTER_SAME_DAY",
        });
        await tx.rosterAssignment.updateMany({
          where: { id: { in: assignments.map(item => item.id) } },
          data: { status: "PENDING", confirmedAt: null },
        });
        const when = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" });
        const notices = assignments.flatMap(item =>
          (item.partnerPersonId ? [item.personId, item.partnerPersonId] : [item.personId]).map(personId => ({
            id: `rescheduled:${item.id}:${now.getTime()}:${personId}`, churchId: pilot.churchId, personId, kind: "rescheduled",
            title: "O horário da sua escala mudou", body: `${title} · ${when.format(serviceAt)}. Responda novamente no portal.`,
            path: "/app/servir/meu-espaco/#escala-" + item.id, expiresAt: serviceAt, createdAt: now,
          })),
        );
        if (notices.length) await tx.rosterNotice.createMany({ data: notices, skipDuplicates: true });
        const declined = await tx.rosterAssignment.findMany({
          where: { slot: { rosterId }, status: "DECLINED" }, select: { id: true },
        });
        if (declined.length) await tx.rosterNotice.updateMany({
          where: { churchId: pilot.churchId, kind: "substitute", expiresAt: { gt: now },
            OR: declined.map(item => ({ id: { startsWith: `substitute:${item.id}:` } })) },
          data: { expiresAt: now },
        });
      } else if (changed) {
        const assignments = await tx.rosterAssignment.count({
          where: { slot: { rosterId }, status: { in: ["PENDING", "CONFIRMED"] } },
        });
        if (assignments > 0) throw new ConflictException("O horário fica fixo após a primeira pessoa ser escalada no rascunho.");
      }
      const result = await tx.roster.updateMany({
        where: { id: rosterId, status: roster.status, updatedAt: roster.updatedAt },
        data: { title, serviceAt, ...(input.moduleId !== undefined ? { moduleId: input.moduleId } : {}) },
      });
      if (result.count !== 1) throw new ConflictException("A escala mudou. Abra novamente para editar.");
      await tx.auditLog.create({ data: {
        actorUserId: actor.userId, action: changed && published ? "roster.reschedule" : "roster.update", resourceType: "roster", resourceId: rosterId,
        organizationId: pilot.organizationId, churchId: pilot.churchId,
        ...(changed ? { metadata: { previousAt: roster.serviceAt.toISOString(), serviceAt: serviceAt.toISOString() } } : {}),
      } });
      return this.toRosterDto(await tx.roster.findUniqueOrThrow({ where: { id: rosterId } }));
    });
  }

  private async assertRosterModule(
    tx: Prisma.TransactionClient, ministryId: string | null | undefined, moduleId: string | null | undefined,
  ) {
    if (!moduleId) return null;
    const module = ministryId ? await tx.ministryRosterModule.findFirst({ where: { id: moduleId, ministryId }, select: { id: true, name: true, rules: true } }) : null;
    if (!module) throw new BadRequestException("Selecione um módulo deste ministério.");
    return module;
  }

  async editRosterSlot(actor: AuthUser, rosterId: string, slotId: string, label: string, location: PositionLocation & { qualification?: string | null } = {}) {
    const pilot = await this.pilot.getPilotChurch();
    const roster = await this.requireRoster(rosterId, pilot);
    await this.assertRosterScope(actor, roster, pilot);
    this.assertRosterDraft(roster);
    const roleLabel = label.trim();
    if (!roleLabel) throw new BadRequestException("Informe o nome da posição.");
    const qualification = typeof location.qualification === "string" ? location.qualification.trim().toLowerCase() : undefined;
    if (qualification && !/^[a-z0-9_-]{1,40}$/.test(qualification)) throw new BadRequestException("Habilitação inválida.");
    const functionLabel = qualification ? LOUVOR_QUALIFICATION_LABELS[qualification] : undefined;

    return this.prisma.$transaction(async tx => {
      const result = await tx.rosterSlot.updateMany({
        where: { id: slotId, rosterId, roster: { status: "DRAFT" } },
        data: {
          roleLabel: functionLabel ?? roleLabel,
          ...readPositionLocation(location),
          ...(qualification !== undefined ? { requiredQualification: qualification || null } : {}),
        },
      });
      if (result.count !== 1) throw new NotFoundException("Posição não encontrada em uma escala editável.");
      await tx.auditLog.create({ data: {
        actorUserId: actor.userId, action: "roster.slot.update", resourceType: "roster_slot", resourceId: slotId,
        organizationId: pilot.organizationId, churchId: pilot.churchId, metadata: { rosterId },
      } });
      return this.toSlotDto(await tx.rosterSlot.findUniqueOrThrow({ where: { id: slotId } }));
    }, { isolationLevel: "Serializable" });
  }

  async rosterPdf(actor: AuthUser, rosterId: string) {
    const scope = await this.pilot.getPilotChurch();
    const roster = await this.requireRoster(rosterId, scope);
    await this.assertRosterScope(actor, roster, scope);
    const document = await this.prisma.roster.findFirst({
      where: { id: rosterId, churchId: scope.churchId, organizationId: scope.organizationId },
      select: {
        title: true, serviceAt: true, status: true,
        module: { select: { name: true } }, ministry: { select: { name: true } },
        slots: { orderBy: [{ sortOrder: "asc" }, { id: "asc" }], select: {
          roleLabel: true, sector: true, zone: true, side: true,
          assignments: {
            where: { status: { in: ["PENDING", "CONFIRMED"] } },
            select: { status: true, person: { select: { displayName: true } }, partner: { select: { displayName: true } } },
          },
        } },
      },
    });
    if (!document) throw new NotFoundException("Escala não encontrada.");
    return renderRosterPdf(document);
  }

  async listRosters(actor: AuthUser) {
    const pilot = await this.pilot.getPilotChurch();
    this.assertLead(actor, pilot.organizationId, pilot.churchId);
    const isAdmin = canAdministerMinistries(actor.grants, {
      organizationId: pilot.organizationId,
      churchId: pilot.churchId,
    });
    const scopedIds = isAdmin
      ? []
      : actor.grants
          .filter(grant => grant.roleCode === ROLE_CODES.LIDER_MINISTERIO &&
            grant.organizationId === pilot.organizationId &&
            grant.churchId === pilot.churchId && Boolean(grant.ministryId))
          .map(grant => grant.ministryId as string);
    if (!isAdmin && actor.personId && scopedIds.length === 0) {
      const led = await this.prisma.ministry.findMany({
        where: {
          organizationId: pilot.organizationId,
          churchId: pilot.churchId,
          leaderPersonId: actor.personId,
        },
        select: { id: true },
      });
      scopedIds.push(...led.map(item => item.id));
    }
    const rows = await this.prisma.roster.findMany({
      where: {
        organizationId: pilot.organizationId,
        churchId: pilot.churchId,
        ...(!isAdmin ? { ministryId: { in: scopedIds } } : {}),
      },
      orderBy: { serviceAt: "desc" },
      include: {
        slots: {
          orderBy: { sortOrder: "asc" },
          include: { assignments: true },
        },
      },
    });
    const visible = await this.rostersVisibleToActor(actor, pilot, isAdmin, rows);

    return {
      churchId: pilot.churchId,
      rosters: visible.map((row) => ({
        ...this.toRosterDto(row),
        slots: row.slots.map((slot) => ({
          ...this.toSlotDto(slot),
          assignments: slot.assignments.map((a) => this.toAssignmentDto(a)),
        })),
      })),
    };
  }

  async updateRosterModules(
    actor: AuthUser,
    ministryId: string,
    membershipId: string,
    input: { addModuleIds: string[]; removeModuleIds: string[] },
  ) {
    const pilot = await this.pilot.getPilotChurch();
    const ministry = await this.requireMinistry(ministryId, pilot);
    this.assertManageMinistry(actor, ministry);
    const saved = await this.prisma.$transaction(tx => patchMembershipModules(
      tx as never, actor, pilot, ministry, membershipId, input,
    ));
    await this.prisma.auditLog.create({ data: {
      actorUserId: actor.userId, action: "ministry.roster_module.membership", resourceType: "ministry_membership",
      resourceId: membershipId, organizationId: pilot.organizationId, churchId: pilot.churchId,
      metadata: { ministryId, addModuleIds: input.addModuleIds, removeModuleIds: input.removeModuleIds },
    } });
    return saved;
  }

  async updateRosterCapacity(actor: AuthUser, rosterId: string, groups: { id: string; count: number }[]) {
    const pilot = await this.pilot.getPilotChurch();
    const roster = await this.prisma.roster.findFirst({
      where: { id: rosterId, organizationId: pilot.organizationId, churchId: pilot.churchId },
      include: {
        ministry: { select: { id: true, leaderPersonId: true } },
        module: { select: { name: true, rules: true } },
        slots: { orderBy: { sortOrder: "asc" }, include: { assignments: { where: { status: { in: ["PENDING", "CONFIRMED"] } }, select: { status: true } } } },
      },
    });
    if (!roster) throw new NotFoundException("Escala não encontrada");
    await this.assertRosterScope(actor, roster, pilot);
    const saved = await this.prisma.$transaction(tx => applyCapacity(tx as never, roster, groups));
    await this.prisma.auditLog.create({ data: {
      actorUserId: actor.userId, action: "roster.capacity", resourceType: "roster", resourceId: rosterId,
      organizationId: pilot.organizationId, churchId: pilot.churchId, metadata: { groups },
    } });
    return saved;
  }

  async publishRoster(actor: AuthUser, rosterId: string) {
    const pilot = await this.pilot.getPilotChurch();
    this.assertLead(actor, pilot.organizationId, pilot.churchId);
    const roster = await this.requireRoster(rosterId, pilot);
    await this.assertRosterScope(actor, roster, pilot);
    if (roster.ministryId && !canAdministerMinistries(actor.grants, pilot)) {
      const ministry = await this.requireMinistry(roster.ministryId, pilot);
      const access = await loadRosterAccess(this.prisma as never, actor, ministry, pilot);
      const { config } = await readOrganizationConfig(this.prisma, pilot);
      const pattern = config.patterns[
        (roster.moduleId ? config.modules[roster.moduleId]?.pattern : null) ?? classifyMinistry(config, ministry).pattern
      ];
      const delegated = access.scope === "modules" && Boolean(roster.moduleId && access.moduleIds.includes(roster.moduleId)) && pattern.moduleLeadersPublish;
      if (!delegated) {
        if (ministry.slug === "atmosfera" || louvorMinistrySlug(ministry.slug)) assertCanManageRosterMonth(actor, ministry, pilot);
        else if (access.scope === "modules") {
          throw new ForbiddenException("Somente a liderança do ministério pode publicar esta escala.");
        }
      }
    }

    if (roster.status !== "DRAFT") {
      throw new ConflictException({
        code: "ROSTER_NOT_DRAFT",
        message: "Só DRAFT pode ser publicado",
      });
    }

    const withSlots = await this.prisma.roster.findFirst({
      where: { id: rosterId },
      include: {
        slots: {
          include: {
            assignments: {
              where: { status: { in: ["PENDING", "CONFIRMED"] } },
            },
          },
        },
      },
    });
    if (!withSlots?.slots.length) {
      throw new BadRequestException({
        code: "ROSTER_EMPTY",
        message: "Publique apenas escalas com ao menos um slot",
      });
    }

    const personIds = new Set<string>();
    for (const slot of withSlots.slots) {
      for (const assignment of slot.assignments) {
        personIds.add(assignment.personId);
        if (assignment.partnerPersonId) {
          personIds.add(assignment.partnerPersonId);
        }
      }
    }

    await assertNoRosterDayConflict(this.prisma, {
      churchId: pilot.churchId, serviceAt: roster.serviceAt, personIds: [...personIds],
      excludeRosterId: rosterId, conflictCode: "ROSTER_SERVICE_CONFLICT",
    });

    // Pessoas duplicadas entre slots desta escala.
    const active = withSlots.slots.flatMap((s) => s.assignments);
    const seen = new Set<string>();
    for (const assignment of active) {
      for (const pid of [
        assignment.personId,
        assignment.partnerPersonId,
      ].filter(Boolean) as string[]) {
        if (seen.has(pid)) {
          throw new ConflictException({
            code: "ROSTER_INTERNAL_CONFLICT",
            message:
              "Pessoa aparece em mais de um slot PENDING/CONFIRMED desta escala",
          });
        }
        seen.add(pid);
      }
    }

    const dto = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.roster.update({
        where: { id: rosterId },
        data: { status: "PUBLISHED" },
      });
      await tx.auditLog.create({
        data: {
          actorUserId: actor.userId,
          action: "roster.publish",
          resourceType: "roster",
          resourceId: rosterId,
          organizationId: pilot.organizationId,
          churchId: pilot.churchId,
          metadata: {
            from: "DRAFT",
            to: "PUBLISHED",
            slotCount: withSlots.slots.length,
            activeAssignmentCount: withSlots.slots.reduce(
              (n, s) => n + s.assignments.length,
              0,
            ),
          },
        },
      });
      return this.toRosterDto(updated);
    });

    await publishAssignmentNotices(this.prisma as never, pilot, withSlots.slots.flatMap(slot =>
      slot.assignments.filter(assignment => assignment.status === "PENDING").map(assignment => ({
        id: assignment.id, personId: assignment.personId, partnerPersonId: assignment.partnerPersonId,
      })),
    ));

    // RF-015: pedidos de confirmação via outbox mock (soft-fail).
    for (const slot of withSlots.slots) {
      for (const assignment of slot.assignments) {
        if (assignment.status !== "PENDING") continue;
        await this.softRosterAlert(actor, {
          assignmentId: assignment.id,
          kind: "confirm_request",
          personId: assignment.personId,
          rosterTitle: roster.title,
        });
      }
    }

    return dto;
  }

  async publishRosterMonth(actor: AuthUser, ministryId: string, month: string) {
    if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month)) {
      throw new BadRequestException("Informe o mês no formato AAAA-MM.");
    }
    const pilot = await this.pilot.getPilotChurch();
    this.assertLead(actor, pilot.organizationId, pilot.churchId);
    const serviceAt = churchMonthRange(month);
    const scope = { organizationId: pilot.organizationId, churchId: pilot.churchId };
    const activeStatuses = { in: ["PENDING", "CONFIRMED"] as ("PENDING" | "CONFIRMED")[] };

    const result = await writeRosterAssignment(this.prisma, async tx => {
      const ministry = await tx.ministry.findFirst({ where: { ...scope, id: ministryId }, select: { leaderPersonId: true, slug: true } });
      if (!ministry) throw new NotFoundException("Ministério não encontrado");
      let allowedModules: string[] | null = null;
      if (!canManageRosterMonth(actor, ministry, pilot)) {
        const access = await loadRosterAccess(tx as never, actor, { id: ministryId, ...ministry }, pilot);
        const { config } = await readOrganizationConfig(tx, pilot);
        if (access.scope === "modules") {
          allowedModules = access.moduleIds.filter(id =>
            config.patterns[config.modules[id]?.pattern ?? classifyMinistry(config, { id: ministryId, slug: ministry.slug }).pattern].moduleLeadersPublish);
        }
        if (!allowedModules?.length) assertCanManageRosterMonth(actor, ministry, pilot);
      }

      const drafts = await tx.roster.findMany({
        where: { ...scope, ministryId, serviceAt, status: "DRAFT", slots: { some: {} }, ...(allowedModules ? { moduleId: { in: allowedModules } } : {}) },
        orderBy: [{ serviceAt: "asc" }, { id: "asc" }],
        select: { id: true, title: true, serviceAt: true, slots: { select: {
          assignments: { where: { status: activeStatuses }, select: { id: true, personId: true, partnerPersonId: true, status: true } },
        } } },
      });
      const ids = drafts.map(roster => roster.id);
      const assignedDays = new Map<string, Set<string>>();
      const alerts = [];
      for (const roster of drafts) {
        const day = churchDayKey(roster.serviceAt);
        for (const assignment of roster.slots.flatMap(slot => slot.assignments)) {
          for (const personId of [assignment.personId, assignment.partnerPersonId]) {
            if (!personId) continue;
            const days = assignedDays.get(personId) ?? new Set<string>();
            if (days.has(day)) throw this.rosterMonthConflict();
            days.add(day);
            assignedDays.set(personId, days);
          }
          if (assignment.status === "PENDING") alerts.push({ ...assignment, title: roster.title });
        }
      }
      if (assignedDays.size) {
        const people = [...assignedDays.keys()];
        const otherAssignments = await tx.rosterAssignment.findMany({
          where: { status: activeStatuses, OR: [{ personId: { in: people } }, { partnerPersonId: { in: people } }],
            slot: { roster: { ...scope, serviceAt, id: { notIn: ids } } } },
          select: { personId: true, partnerPersonId: true, slot: { select: { roster: { select: { serviceAt: true } } } } },
        });
        for (const assignment of otherAssignments) {
          const day = churchDayKey(assignment.slot.roster.serviceAt);
          if (assignedDays.get(assignment.personId)?.has(day) ||
              (assignment.partnerPersonId && assignedDays.get(assignment.partnerPersonId)?.has(day))) {
            throw this.rosterMonthConflict();
          }
        }
      }
      if (ids.length) {
        const updated = await tx.roster.updateMany({ where: { id: { in: ids }, status: "DRAFT" }, data: { status: "PUBLISHED" } });
        if (updated.count !== ids.length) {
          throw new ConflictException("As escalas do mês foram alteradas. Atualize a agenda antes de publicar.");
        }
        await tx.auditLog.createMany({ data: drafts.map(roster => ({
          ...scope, actorUserId: actor.userId, action: "roster.publish", resourceType: "roster", resourceId: roster.id,
          metadata: { from: "DRAFT", to: "PUBLISHED", month, slotCount: roster.slots.length,
            activeAssignmentCount: roster.slots.reduce((count, slot) => count + slot.assignments.length, 0) },
        })) });
        await publishAssignmentNotices(tx as never, pilot, alerts);
      }
      return { count: ids.length, alerts };
    });

    for (const assignment of result.alerts) {
      await this.softRosterAlert(actor, {
        assignmentId: assignment.id, kind: "confirm_request", personId: assignment.personId, rosterTitle: assignment.title,
      });
    }
    return { publishedRosters: result.count };
  }

  private rosterMonthConflict() {
    return new ConflictException({
      code: "ROSTER_SERVICE_CONFLICT",
      message: "Revise as escalas do mês: uma pessoa tem mais de uma designação no mesmo dia.",
    });
  }

  async closeRoster(actor: AuthUser, rosterId: string) {
    const pilot = await this.pilot.getPilotChurch();
    this.assertLead(actor, pilot.organizationId, pilot.churchId);
    const roster = await this.requireRoster(rosterId, pilot);
    await this.assertRosterScope(actor, roster, pilot);

    if (roster.status !== "PUBLISHED") {
      throw new ConflictException({
        code: "ROSTER_NOT_PUBLISHED",
        message: "Só PUBLISHED pode ser fechada",
      });
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.roster.update({
        where: { id: rosterId },
        data: { status: "CLOSED" },
      });
      await tx.auditLog.create({
        data: {
          actorUserId: actor.userId,
          action: "roster.close",
          resourceType: "roster",
          resourceId: rosterId,
          organizationId: pilot.organizationId,
          churchId: pilot.churchId,
          metadata: { from: "PUBLISHED", to: "CLOSED" },
        },
      });
      return this.toRosterDto(updated);
    });
  }

  async addSlot(
    actor: AuthUser,
    rosterId: string,
    input: PositionLocation & {
      roleLabel: string;
      requiresCouple?: boolean;
      sortOrder?: number;
    },
  ) {
    const pilot = await this.pilot.getPilotChurch();
    this.assertLead(actor, pilot.organizationId, pilot.churchId);
    const roster = await this.requireRoster(rosterId, pilot);
    await this.assertRosterScope(actor, roster, pilot);
    this.assertRosterDraft(roster);

    const roleLabel = input.roleLabel?.trim();
    if (!roleLabel) {
      throw new BadRequestException("roleLabel é obrigatório");
    }

    return this.prisma.$transaction(async (tx) => {
      const slot = await tx.rosterSlot.create({
        data: {
          rosterId,
          roleLabel,
          ...readPositionLocation(input),
          requiresCouple: Boolean(input.requiresCouple),
          sortOrder: input.sortOrder ?? 0,
        },
      });
      await tx.auditLog.create({
        data: {
          actorUserId: actor.userId,
          action: "roster.slot.create",
          resourceType: "roster_slot",
          resourceId: slot.id,
          organizationId: pilot.organizationId,
          churchId: pilot.churchId,
          metadata: { rosterId, roleLabel },
        },
      });
      return this.toSlotDto(slot);
    });
  }

  async addAssignment(
    actor: AuthUser,
    slotId: string,
    input: {
      personId: string;
      partnerPersonId?: string;
      coupleExceptionId?: string;
    },
  ) {
    const pilot = await this.pilot.getPilotChurch();
    this.assertLead(actor, pilot.organizationId, pilot.churchId);

    const slot = await this.prisma.rosterSlot.findFirst({
      where: { id: slotId },
      include: {
        roster: true,
      },
    });
    if (
      !slot ||
      slot.roster.organizationId !== pilot.organizationId ||
      slot.roster.churchId !== pilot.churchId
    ) {
      throw new NotFoundException("Slot de escala não encontrado");
    }
    // PUBLISHED ainda aceita designações; CLOSED trava.
    await this.assertRosterScope(actor, slot.roster, pilot);
    this.assertRosterNotClosed(slot.roster);

    if (!input.personId?.trim()) {
      throw new BadRequestException("personId é obrigatório");
    }
    assertDistinctRosterPartners(input.personId, input.partnerPersonId);
    await this.requirePerson(input.personId, pilot.organizationId);

    const personIds = [
      input.personId,
      input.partnerPersonId,
    ].filter(Boolean) as string[];

    if (slot.requiresCouple && !input.partnerPersonId?.trim()) {
      await this.assertCoupleExceptionAllowsSolo(
        pilot,
        {
          personId: input.personId,
          slotId,
          rosterId: slot.rosterId,
          ministryId: slot.roster.ministryId,
          coupleExceptionId: input.coupleExceptionId,
        },
      );
    }

    if (input.partnerPersonId) {
      await this.requirePerson(input.partnerPersonId, pilot.organizationId);
    }

    await this.assertPersonsSchedulable(
      pilot.churchId,
      slot.roster.serviceAt,
      personIds,
    );

    return writeRosterAssignment(this.prisma, async (tx) => {
      const current = await tx.rosterSlot.findFirst({
        where: { id: slotId, roster: { organizationId: pilot.organizationId, churchId: pilot.churchId } },
        include: { roster: true },
      });
      if (!current) throw new NotFoundException("Slot de escala não encontrado");
      this.assertRosterNotClosed(current.roster);
      if (+current.roster.serviceAt !== +slot.roster.serviceAt) {
        throw new ConflictException("O horário do culto mudou. Atualize a escala e tente novamente.");
      }
      await assertOpenModuleSlot(tx, current);
      await assertSlotEligibility(tx, current, personIds);
      await this.assertEventRosterPeople(tx, current.roster, personIds);
      await assertNoRosterDayConflict(tx, {
        churchId: pilot.churchId, serviceAt: current.roster.serviceAt, personIds, conflictCode: "ROSTER_SERVICE_CONFLICT",
      });
      const assignment = await tx.rosterAssignment.create({
        data: {
          slotId,
          personId: input.personId,
          partnerPersonId: input.partnerPersonId ?? null,
          status: "PENDING",
        },
      });
      await tx.auditLog.create({
        data: {
          actorUserId: actor.userId,
          action: "roster.assignment.create",
          resourceType: "roster_assignment",
          resourceId: assignment.id,
          organizationId: pilot.organizationId,
          churchId: pilot.churchId,
          metadata: {
            slotId,
            personId: input.personId,
            partnerPersonId: input.partnerPersonId ?? null,
            coupleExceptionId: input.coupleExceptionId ?? null,
          },
        },
      });
      return this.toAssignmentDto(assignment);
    });
  }

  async confirmAssignment(actor: AuthUser, assignmentId: string) {
    return this.respondAssignment(actor, assignmentId, "CONFIRMED");
  }

  async declineAssignment(actor: AuthUser, assignmentId: string) {
    return this.respondAssignment(actor, assignmentId, "DECLINED");
  }

  private async respondAssignment(
    actor: AuthUser,
    assignmentId: string,
    status: "CONFIRMED" | "DECLINED",
  ) {
    const pilot = await this.pilot.getPilotChurch();
    const loaded = await this.requireAssignmentInChurch(assignmentId, pilot);
    this.assertRosterNotClosed(loaded.roster);
    const isOwn = loaded.roster.status !== "DRAFT" && Boolean(actor.personId) &&
      (actor.personId === loaded.assignment.personId || actor.personId === loaded.assignment.partnerPersonId) &&
      hasAccess(actor.grants, {
        roleCodes: [ROLE_CODES.MEMBRO],
        organizationId: pilot.organizationId,
        churchId: pilot.churchId,
      });
    if (!isOwn) await this.assertRosterScope(actor, loaded.roster, pilot);

    const now = new Date();
    const dto = await writeRosterAssignment(this.prisma, async (tx) => {
      const current = await this.requireAssignmentInChurch(assignmentId, pilot, tx);
      this.assertRosterNotClosed(current.roster);
      if (current.assignment.status === status) return this.toAssignmentDto(current.assignment);
      if (isOwn && current.roster.status === "DRAFT") throw new ForbiddenException("A escala ainda não foi publicada.");
      this.assertNotSubstituted(current.assignment);
      if (status === "CONFIRMED") {
        const slot = { ...current.slot, roster: current.roster };
        await assertOpenModuleSlot(tx, slot, assignmentId);
        await assertSlotEligibility(tx, slot, [current.assignment.personId, current.assignment.partnerPersonId].filter((id): id is string => Boolean(id)));
        await assertNoRosterDayConflict(tx, {
          churchId: pilot.churchId, serviceAt: current.roster.serviceAt,
          personIds: [current.assignment.personId, current.assignment.partnerPersonId].filter((id): id is string => Boolean(id)),
          excludeAssignmentId: assignmentId, conflictCode: "ROSTER_SERVICE_CONFLICT",
        });
      }
      const aggregate = await appendParticipantResponse(tx as never, current.assignment, actor.personId, status, now);
      const next = aggregate ?? status;
      const updated = await tx.rosterAssignment.update({
        where: { id: assignmentId },
        data:
          next === "CONFIRMED"
            ? { status: next, confirmedAt: now, declinedAt: null }
            : next === "DECLINED"
              ? { status: next, declinedAt: now, confirmedAt: null }
              : { status: "PENDING", confirmedAt: null, declinedAt: null },
      });
      await tx.auditLog.create({
        data: {
          actorUserId: actor.userId,
          action:
            status === "CONFIRMED"
              ? "roster.assignment.confirm"
              : "roster.assignment.decline",
          resourceType: "roster_assignment",
          resourceId: assignmentId,
          organizationId: pilot.organizationId,
          churchId: pilot.churchId,
          metadata: {},
        },
      });
      return this.toAssignmentDto(updated);
    });
    await this.softRosterAlert(actor, {
      assignmentId,
      kind: status === "CONFIRMED" ? "confirm" : "decline",
      personId: loaded.assignment.personId,
      rosterTitle: loaded.roster.title,
    });
    return dto;
  }

  async substituteAssignment(
    actor: AuthUser,
    assignmentId: string,
    input: {
      personId: string;
      partnerPersonId?: string;
      coupleExceptionId?: string;
    },
  ) {
    const pilot = await this.pilot.getPilotChurch();
    this.assertLead(actor, pilot.organizationId, pilot.churchId);
    const loaded = await this.requireAssignmentInChurch(assignmentId, pilot);
    await this.assertRosterScope(actor, loaded.roster, pilot);
    this.assertRosterNotClosed(loaded.roster);

    if (!input.personId?.trim()) {
      throw new BadRequestException("personId é obrigatório");
    }
    assertDistinctRosterPartners(input.personId, input.partnerPersonId);
    await this.requirePerson(input.personId, pilot.organizationId);

    const personIds = [
      input.personId,
      input.partnerPersonId,
    ].filter(Boolean) as string[];

    if (loaded.slot.requiresCouple && !input.partnerPersonId?.trim()) {
      await this.assertCoupleExceptionAllowsSolo(pilot, {
        personId: input.personId,
        slotId: loaded.slot.id,
        rosterId: loaded.roster.id,
        ministryId: loaded.roster.ministryId,
        coupleExceptionId: input.coupleExceptionId,
      });
    }
    if (input.partnerPersonId) {
      await this.requirePerson(input.partnerPersonId, pilot.organizationId);
    }

    await this.assertPersonsSchedulable(
      pilot.churchId,
      loaded.roster.serviceAt,
      personIds,
    );

    const dto = await writeRosterAssignment(this.prisma, async (tx) => {
      const current = await this.requireAssignmentInChurch(assignmentId, pilot, tx);
      this.assertRosterNotClosed(current.roster);
      this.assertNotSubstituted(current.assignment);
      const slot = { ...current.slot, roster: current.roster };
      await assertOpenModuleSlot(tx, slot, assignmentId);
      await assertSlotEligibility(tx, slot, personIds);
      await this.assertEventRosterPeople(tx, slot.roster, personIds);
      await assertNoRosterDayConflict(tx, {
        churchId: pilot.churchId, serviceAt: current.roster.serviceAt, personIds,
        excludeAssignmentId: assignmentId, conflictCode: "ROSTER_SERVICE_CONFLICT",
      });
      await tx.rosterAssignment.update({
        where: { id: assignmentId },
        data: { status: "SUBSTITUTED" },
      });
      const substitute = await tx.rosterAssignment.create({
        data: {
          slotId: loaded.assignment.slotId,
          personId: input.personId,
          partnerPersonId: input.partnerPersonId ?? null,
          status: "PENDING",
          substituteForId: assignmentId,
        },
      });
      await tx.auditLog.create({
        data: {
          actorUserId: actor.userId,
          action: "roster.assignment.substitute",
          resourceType: "roster_assignment",
          resourceId: substitute.id,
          organizationId: pilot.organizationId,
          churchId: pilot.churchId,
          metadata: {
            replacedAssignmentId: assignmentId,
            personId: input.personId,
            coupleExceptionId: input.coupleExceptionId ?? null,
          },
        },
      });
      return this.toAssignmentDto(substitute);
    });
    await this.softRosterAlert(actor, {
      assignmentId: dto.id,
      kind: "substitute",
      personId: input.personId,
      rosterTitle: loaded.roster.title,
    });
    return dto;
  }

  async resendAssignmentAlert(
    actor: AuthUser,
    assignmentId: string,
    kind: RosterAlertKind,
  ) {
    const pilot = await this.pilot.getPilotChurch();
    this.assertLead(actor, pilot.organizationId, pilot.churchId);
    const loaded = await this.requireAssignmentInChurch(assignmentId, pilot);
    await this.assertRosterScope(actor, loaded.roster, pilot);
    if (!this.channels) {
      return { notified: 0, outbox: [], reused: false };
    }
    return this.channels.enqueueRosterAlert({
      actor,
      assignmentId,
      kind,
      personId: loaded.assignment.personId,
      rosterTitle: loaded.roster.title,
    });
  }

  // —— RF-014 disponibilidade / impedimentos ——

  private async recurringAvailabilityScope(actor: AuthUser, ministryId: string, personId: string) {
    const { churchId, organizationId } = await this.pilot.getPilotChurch();
    const ministry = await this.requireMinistry(ministryId, { churchId, organizationId });
    this.assertManageMinistry(actor, ministry);
    if (!personId || !await this.prisma.ministryMembership.findFirst({
      where: { churchId, organizationId, ministryId, personId, status: "ATIVO", person: { status: "ACTIVE" } },
      select: { id: true },
    })) throw new NotFoundException("Selecione um integrante ativo do ministério.");
    return { churchId, organizationId, personId };
  }

  async recurringAvailability(actor: AuthUser, ministryId: string, personId: string) {
    const scope = await this.recurringAvailabilityScope(actor, ministryId, personId);
    const rows = await this.prisma.volunteerAvailability.findMany({
      where: { ...scope, active: true }, orderBy: [{ weekday: "asc" }, { startMinute: "asc" }],
    });
    const groups = new Map<string, ReturnType<typeof utcWeeklyWindowsToRiachoLocal>>();
    for (const row of rows) {
      const id = row.groupId ?? row.id;
      const windows = groups.get(id) ?? [];
      groups.set(id, [...windows, ...utcWeeklyWindowsToRiachoLocal([row])]);
    }
    const windows = [...groups].map(([id, segments]) => {
      if (segments.length > 1 && segments.every(window => window.weekday === segments[0].weekday)) {
        return { id, segments: [{
          weekday: segments[0].weekday,
          startMinute: Math.min(...segments.map(window => window.startMinute)),
          endMinute: Math.max(...segments.map(window => window.endMinute)),
        }] };
      }
      return { id, segments };
    });
    return { windows };
  }

  async saveRecurringAvailability(actor: AuthUser, ministryId: string, input: {
    personId: string; weekday: number; startMinute: number; endMinute: number; replaceId?: string;
  }) {
    const scope = await this.recurringAvailabilityScope(actor, ministryId, input.personId);
    this.assertWeekday(input.weekday);
    this.assertMinuteWindow(input.startMinute, input.endMinute);
    const windows = riachoWeeklyWindowToUtc(input);
    const groupId = randomUUID();
    return this.prisma.$transaction(async tx => {
      if (input.replaceId) await this.deactivateRecurringWindow(tx, scope, input.replaceId);
      await tx.volunteerAvailability.createMany({ data: windows.map(window => ({ ...scope, ...window, groupId })) });
      await tx.auditLog.create({ data: {
        churchId: scope.churchId, organizationId: scope.organizationId, actorUserId: actor.userId,
        action: input.replaceId ? "roster.availability.update" : "roster.availability.create",
        resourceType: "volunteer_availability", resourceId: groupId,
        metadata: { personId: scope.personId, ministryId },
      } });
      return { id: groupId };
    });
  }

  async removeRecurringAvailability(actor: AuthUser, ministryId: string, personId: string, id: string) {
    const scope = await this.recurringAvailabilityScope(actor, ministryId, personId);
    return this.prisma.$transaction(async tx => {
      await this.deactivateRecurringWindow(tx, scope, id);
      await tx.auditLog.create({ data: {
        churchId: scope.churchId, organizationId: scope.organizationId, actorUserId: actor.userId,
        action: "roster.availability.deactivate", resourceType: "volunteer_availability",
        resourceId: id, metadata: { personId, ministryId },
      } });
      return { removed: true };
    });
  }

  private async deactivateRecurringWindow(
    tx: Prisma.TransactionClient,
    scope: { organizationId: string; churchId: string; personId: string },
    id: string,
  ) {
    const result = await tx.volunteerAvailability.updateMany({
      where: { ...scope, active: true, OR: [{ id, groupId: null }, { groupId: id }] },
      data: { active: false },
    });
    if (!result.count) throw new NotFoundException("Disponibilidade não encontrada.");
  }

  async createAvailability(
    actor: AuthUser,
    input: {
      personId: string;
      weekday: number;
      startMinute: number;
      endMinute: number;
      notes?: string | null;
    },
  ) {
    const pilot = await this.pilot.getPilotChurch();
    this.assertLead(actor, pilot.organizationId, pilot.churchId);
    await this.requirePerson(input.personId, pilot.organizationId);
    this.assertWeekday(input.weekday);
    this.assertMinuteWindow(input.startMinute, input.endMinute);

    return this.prisma.$transaction(async (tx) => {
      const row = await tx.volunteerAvailability.create({
        data: {
          organizationId: pilot.organizationId,
          churchId: pilot.churchId,
          personId: input.personId,
          weekday: input.weekday,
          startMinute: input.startMinute,
          endMinute: input.endMinute,
          notes: input.notes?.trim() || null,
          active: true,
        },
      });
      await tx.auditLog.create({
        data: {
          actorUserId: actor.userId,
          action: "roster.availability.create",
          resourceType: "volunteer_availability",
          resourceId: row.id,
          organizationId: pilot.organizationId,
          churchId: pilot.churchId,
          metadata: { personId: input.personId, weekday: input.weekday },
        },
      });
      return this.toAvailabilityDto(row);
    });
  }

  async listAvailability(actor: AuthUser, personId?: string) {
    const pilot = await this.pilot.getPilotChurch();
    this.assertLead(actor, pilot.organizationId, pilot.churchId);
    const rows = await this.prisma.volunteerAvailability.findMany({
      where: {
        organizationId: pilot.organizationId,
        churchId: pilot.churchId,
        ...(personId ? { personId } : {}),
      },
      orderBy: [{ personId: "asc" }, { weekday: "asc" }, { startMinute: "asc" }],
      take: 200,
    });
    return {
      churchId: pilot.churchId,
      availabilities: rows.map((r) => this.toAvailabilityDto(r)),
    };
  }

  async deactivateAvailability(actor: AuthUser, availabilityId: string) {
    const pilot = await this.pilot.getPilotChurch();
    this.assertLead(actor, pilot.organizationId, pilot.churchId);
    const row = await this.prisma.volunteerAvailability.findFirst({
      where: {
        id: availabilityId,
        organizationId: pilot.organizationId,
        churchId: pilot.churchId,
      },
    });
    if (!row) throw new NotFoundException("Disponibilidade não encontrada");

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.volunteerAvailability.update({
        where: { id: availabilityId },
        data: { active: false },
      });
      await tx.auditLog.create({
        data: {
          actorUserId: actor.userId,
          action: "roster.availability.deactivate",
          resourceType: "volunteer_availability",
          resourceId: availabilityId,
          organizationId: pilot.organizationId,
          churchId: pilot.churchId,
          metadata: {},
        },
      });
      return this.toAvailabilityDto(updated);
    });
  }

  async createImpediment(
    actor: AuthUser,
    input: {
      personId: string;
      startsAt: string;
      endsAt: string;
      reason?: string | null;
    },
  ) {
    const pilot = await this.pilot.getPilotChurch();
    this.assertLead(actor, pilot.organizationId, pilot.churchId);
    await this.requirePerson(input.personId, pilot.organizationId);
    const startsAt = new Date(input.startsAt);
    const endsAt = new Date(input.endsAt);
    if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime())) {
      throw new BadRequestException("startsAt/endsAt inválidos");
    }
    if (endsAt.getTime() <= startsAt.getTime()) {
      throw new BadRequestException("endsAt deve ser após startsAt");
    }

    return this.prisma.$transaction(async (tx) => {
      const row = await tx.volunteerImpediment.create({
        data: {
          organizationId: pilot.organizationId,
          churchId: pilot.churchId,
          personId: input.personId,
          startsAt,
          endsAt,
          reason: input.reason?.trim() || null,
          createdByUserId: actor.userId,
        },
      });
      await tx.auditLog.create({
        data: {
          actorUserId: actor.userId,
          action: "roster.impediment.create",
          resourceType: "volunteer_impediment",
          resourceId: row.id,
          organizationId: pilot.organizationId,
          churchId: pilot.churchId,
          metadata: { personId: input.personId },
        },
      });
      return this.toImpedimentDto(row);
    });
  }

  async listImpediments(actor: AuthUser, personId?: string) {
    const pilot = await this.pilot.getPilotChurch();
    this.assertLead(actor, pilot.organizationId, pilot.churchId);
    const rows = await this.prisma.volunteerImpediment.findMany({
      where: {
        organizationId: pilot.organizationId,
        churchId: pilot.churchId,
        ...(personId ? { personId } : {}),
      },
      orderBy: { startsAt: "asc" },
      take: 200,
    });
    return {
      churchId: pilot.churchId,
      impediments: rows.map((r) => this.toImpedimentDto(r)),
    };
  }

  async deleteImpediment(actor: AuthUser, impedimentId: string) {
    const pilot = await this.pilot.getPilotChurch();
    this.assertLead(actor, pilot.organizationId, pilot.churchId);
    const row = await this.prisma.volunteerImpediment.findFirst({
      where: {
        id: impedimentId,
        organizationId: pilot.organizationId,
        churchId: pilot.churchId,
      },
    });
    if (!row) throw new NotFoundException("Impedimento não encontrado");

    await this.prisma.$transaction(async (tx) => {
      await tx.volunteerImpediment.delete({ where: { id: impedimentId } });
      await tx.auditLog.create({
        data: {
          actorUserId: actor.userId,
          action: "roster.impediment.delete",
          resourceType: "volunteer_impediment",
          resourceId: impedimentId,
          organizationId: pilot.organizationId,
          churchId: pilot.churchId,
          metadata: { personId: row.personId },
        },
      });
    });
    return { deleted: true, id: impedimentId };
  }

  // —— RF-014 exceções de casal ——

  async simulateCoupleException(
    actor: AuthUser,
    input: {
      personId: string;
      reason: string;
      slotId?: string;
      rosterId?: string;
      ministryId?: string;
      notes?: string | null;
    },
  ) {
    return this.createCoupleException(actor, {
      ...input,
      simulation: true,
      approveNow: false,
    });
  }

  async configureCoupleException(
    actor: AuthUser,
    input: {
      personId: string;
      reason: string;
      slotId?: string;
      rosterId?: string;
      ministryId?: string;
      notes?: string | null;
      approveNow?: boolean;
    },
  ) {
    return this.createCoupleException(actor, {
      ...input,
      simulation: false,
      approveNow: input.approveNow ?? true,
    });
  }

  async listCoupleExceptions(
    actor: AuthUser,
    query: { status?: string; personId?: string },
  ) {
    const pilot = await this.pilot.getPilotChurch();
    this.assertLead(actor, pilot.organizationId, pilot.churchId);
    const rows = await this.prisma.rosterCoupleException.findMany({
      where: {
        organizationId: pilot.organizationId,
        churchId: pilot.churchId,
        ...(query.personId ? { personId: query.personId } : {}),
        ...(query.status
          ? { status: query.status as never }
          : {}),
      },
      orderBy: { createdAt: "desc" },
      take: 200,
    });
    return {
      churchId: pilot.churchId,
      exceptions: rows.map((r) => this.toCoupleExceptionDto(r)),
    };
  }

  async approveCoupleException(actor: AuthUser, exceptionId: string) {
    return this.reviewCoupleException(actor, exceptionId, "APPROVED");
  }

  async rejectCoupleException(actor: AuthUser, exceptionId: string) {
    return this.reviewCoupleException(actor, exceptionId, "REJECTED");
  }

  private async createCoupleException(
    actor: AuthUser,
    input: {
      personId: string;
      reason: string;
      slotId?: string;
      rosterId?: string;
      ministryId?: string;
      notes?: string | null;
      simulation: boolean;
      approveNow: boolean;
    },
  ) {
    const pilot = await this.pilot.getPilotChurch();
    this.assertLead(actor, pilot.organizationId, pilot.churchId);
    await this.requirePerson(input.personId, pilot.organizationId);
    const reason = input.reason?.trim();
    if (!reason) throw new BadRequestException("reason é obrigatório");

    if (input.slotId) {
      const slot = await this.prisma.rosterSlot.findFirst({
        where: { id: input.slotId },
        include: { roster: true },
      });
      if (
        !slot ||
        slot.roster.organizationId !== pilot.organizationId ||
        slot.roster.churchId !== pilot.churchId
      ) {
        throw new NotFoundException("Slot não encontrado");
      }
    }
    if (input.rosterId) {
      await this.requireRoster(input.rosterId, pilot);
    }
    if (input.ministryId) {
      await this.requireMinistry(input.ministryId, pilot);
    }

    const status = input.approveNow ? "APPROVED" : "PENDING";
    const now = input.approveNow ? new Date() : null;

    return this.prisma.$transaction(async (tx) => {
      const row = await tx.rosterCoupleException.create({
        data: {
          organizationId: pilot.organizationId,
          churchId: pilot.churchId,
          ministryId: input.ministryId ?? null,
          rosterId: input.rosterId ?? null,
          slotId: input.slotId ?? null,
          personId: input.personId,
          reason,
          status,
          simulation: input.simulation,
          requestedByUserId: actor.userId,
          reviewedByUserId: input.approveNow ? actor.userId : null,
          reviewedAt: now,
          notes: input.notes?.trim() || null,
        },
      });
      await tx.auditLog.create({
        data: {
          actorUserId: actor.userId,
          action: input.simulation
            ? "roster.couple_exception.simulate"
            : "roster.couple_exception.configure",
          resourceType: "roster_couple_exception",
          resourceId: row.id,
          organizationId: pilot.organizationId,
          churchId: pilot.churchId,
          metadata: { status, personId: input.personId },
        },
      });
      return this.toCoupleExceptionDto(row);
    });
  }

  private async reviewCoupleException(
    actor: AuthUser,
    exceptionId: string,
    status: "APPROVED" | "REJECTED",
  ) {
    const pilot = await this.pilot.getPilotChurch();
    this.assertLead(actor, pilot.organizationId, pilot.churchId);
    const row = await this.prisma.rosterCoupleException.findFirst({
      where: {
        id: exceptionId,
        organizationId: pilot.organizationId,
        churchId: pilot.churchId,
      },
    });
    if (!row) throw new NotFoundException("Exceção de casal não encontrada");
    if (row.status !== "PENDING") {
      throw new ConflictException({
        code: "COUPLE_EXCEPTION_NOT_PENDING",
        message: "Só PENDING pode ser aprovada/rejeitada",
      });
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.rosterCoupleException.update({
        where: { id: exceptionId },
        data: {
          status,
          reviewedByUserId: actor.userId,
          reviewedAt: new Date(),
        },
      });
      await tx.auditLog.create({
        data: {
          actorUserId: actor.userId,
          action:
            status === "APPROVED"
              ? "roster.couple_exception.approve"
              : "roster.couple_exception.reject",
          resourceType: "roster_couple_exception",
          resourceId: exceptionId,
          organizationId: pilot.organizationId,
          churchId: pilot.churchId,
          metadata: { from: "PENDING", to: status },
        },
      });
      return this.toCoupleExceptionDto(updated);
    });
  }

  private async assertCoupleExceptionAllowsSolo(
    pilot: { organizationId: string; churchId: string },
    input: {
      personId: string;
      slotId: string;
      rosterId: string;
      ministryId: string | null;
      coupleExceptionId?: string;
    },
  ): Promise<void> {
    if (input.coupleExceptionId?.trim()) {
      const named = await this.prisma.rosterCoupleException.findFirst({
        where: {
          id: input.coupleExceptionId,
          organizationId: pilot.organizationId,
          churchId: pilot.churchId,
          personId: input.personId,
          status: "APPROVED",
        },
      });
      if (!named || !this.coupleExceptionMatchesScope(named, input)) {
        throw new BadRequestException({
          code: "COUPLE_EXCEPTION_INVALID",
          message:
            "coupleExceptionId inválido/não aprovado para este person/slot",
        });
      }
      return;
    }

    const approved = await this.prisma.rosterCoupleException.findMany({
      where: {
        organizationId: pilot.organizationId,
        churchId: pilot.churchId,
        personId: input.personId,
        status: "APPROVED",
      },
      take: 50,
    });
    if (approved.some((ex) => this.coupleExceptionMatchesScope(ex, input))) {
      return;
    }

    throw new BadRequestException({
      code: "COUPLE_REQUIRED",
      message:
        "Este slot exige casal (partnerPersonId) ou exceção APPROVED (simule/configure)",
    });
  }

  private coupleExceptionMatchesScope(
    ex: {
      slotId: string | null;
      rosterId: string | null;
      ministryId: string | null;
    },
    scope: {
      slotId: string;
      rosterId: string;
      ministryId: string | null;
    },
  ): boolean {
    if (ex.slotId && ex.slotId !== scope.slotId) return false;
    if (ex.rosterId && ex.rosterId !== scope.rosterId) return false;
    if (ex.ministryId && ex.ministryId !== scope.ministryId) return false;
    return true;
  }

  private async assertPersonsSchedulable(
    churchId: string,
    serviceAt: Date,
    personIds: string[],
    db: Pick<Prisma.TransactionClient, "volunteerAvailability" | "volunteerImpediment"> = this.prisma,
  ): Promise<void> {
    for (const personId of personIds) {
      await this.assertPersonAvailable(churchId, personId, serviceAt, db);
      await this.assertNoImpediment(churchId, personId, serviceAt, db);
    }
  }

  private async assertPersonAvailable(
    churchId: string,
    personId: string,
    serviceAt: Date,
    db: Pick<Prisma.TransactionClient, "volunteerAvailability"> = this.prisma,
  ): Promise<void> {
    const windows = await db.volunteerAvailability.findMany({
      where: { churchId, personId, active: true },
      take: 50,
    });
    // Sem janelas cadastradas = disponível por padrão.
    if (!windows.length) return;

    const weekday = serviceAt.getUTCDay();
    const minute =
      serviceAt.getUTCHours() * 60 + serviceAt.getUTCMinutes();
    const ok = windows.some(
      (w) =>
        w.weekday === weekday &&
        minute >= w.startMinute &&
        minute < w.endMinute,
    );
    if (!ok) {
      throw new ConflictException({
        code: "ROSTER_UNAVAILABLE",
        message:
          "Pessoa fora das janelas de disponibilidade para este serviceAt",
      });
    }
  }

  private async assertNoImpediment(
    churchId: string,
    personId: string,
    serviceAt: Date,
    db: Pick<Prisma.TransactionClient, "volunteerImpediment"> = this.prisma,
  ): Promise<void> {
    const hit = await db.volunteerImpediment.findFirst({
      where: {
        churchId,
        personId,
        startsAt: { lte: serviceAt },
        endsAt: { gt: serviceAt },
      },
      select: { id: true },
    });
    if (hit) {
      throw new ConflictException({
        code: "ROSTER_IMPEDIMENT",
        message: "Pessoa possui impedimento no horário do serviceAt",
      });
    }
  }

  private async softRosterAlert(
    actor: AuthUser,
    params: {
      assignmentId: string;
      kind: RosterAlertKind;
      personId: string;
      rosterTitle?: string | null;
    },
  ): Promise<void> {
    // Opt-in explícito para impedir qualquer disparo externo involuntário na HML.
    if (!this.channels || process.env.EKLESIA_ENABLE_ROSTER_NOTIFICATIONS !== "true" ||
        process.env.NEXT_PUBLIC_HML_ENABLED === "true" ||
        process.env.EKLESIA_DISABLE_ROSTER_NOTIFICATIONS === "true") return;
    try {
      await this.channels.enqueueRosterAlert({
        actor,
        ...params,
      });
    } catch {
      // Soft-fail: escala não depende do canal.
    }
  }

  private assertWeekday(weekday: number): void {
    if (!Number.isInteger(weekday) || weekday < 0 || weekday > 6) {
      throw new BadRequestException("weekday deve ser 0–6 (UTC)");
    }
  }

  private assertMinuteWindow(startMinute: number, endMinute: number): void {
    if (
      !Number.isInteger(startMinute) ||
      !Number.isInteger(endMinute) ||
      startMinute < 0 ||
      endMinute > 1440 ||
      endMinute <= startMinute
    ) {
      throw new BadRequestException(
        "startMinute/endMinute inválidos (0–1440, end > start)",
      );
    }
  }

  private toAvailabilityDto(row: {
    id: string;
    organizationId: string;
    churchId: string;
    personId: string;
    weekday: number;
    startMinute: number;
    endMinute: number;
    notes: string | null;
    active: boolean;
    createdAt: Date;
    updatedAt: Date;
  }) {
    return {
      id: row.id,
      organizationId: row.organizationId,
      churchId: row.churchId,
      personId: row.personId,
      weekday: row.weekday,
      startMinute: row.startMinute,
      endMinute: row.endMinute,
      notes: row.notes,
      active: row.active,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private toImpedimentDto(row: {
    id: string;
    organizationId: string;
    churchId: string;
    personId: string;
    startsAt: Date;
    endsAt: Date;
    reason: string | null;
    createdByUserId: string | null;
    createdAt: Date;
    updatedAt: Date;
  }) {
    return {
      id: row.id,
      organizationId: row.organizationId,
      churchId: row.churchId,
      personId: row.personId,
      startsAt: row.startsAt.toISOString(),
      endsAt: row.endsAt.toISOString(),
      reason: row.reason,
      createdByUserId: row.createdByUserId,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private toCoupleExceptionDto(row: {
    id: string;
    organizationId: string;
    churchId: string;
    ministryId: string | null;
    rosterId: string | null;
    slotId: string | null;
    personId: string;
    reason: string;
    status: string;
    simulation: boolean;
    requestedByUserId: string;
    reviewedByUserId: string | null;
    reviewedAt: Date | null;
    notes: string | null;
    createdAt: Date;
    updatedAt: Date;
  }) {
    return {
      id: row.id,
      organizationId: row.organizationId,
      churchId: row.churchId,
      ministryId: row.ministryId,
      rosterId: row.rosterId,
      slotId: row.slotId,
      personId: row.personId,
      reason: row.reason,
      status: row.status,
      simulation: row.simulation,
      requestedByUserId: row.requestedByUserId,
      reviewedByUserId: row.reviewedByUserId,
      reviewedAt: row.reviewedAt?.toISOString() ?? null,
      notes: row.notes,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private assertLead(
    actor: AuthUser,
    organizationId: string,
    churchId: string,
  ): void {
    if (!canLeadMinistry(actor.grants, { organizationId, churchId })) {
      throw new ForbiddenException(
        "Sem permissão de liderança nesta congregação",
      );
    }
  }

  private assertAdminister(
    actor: AuthUser,
    organizationId: string,
    churchId: string,
  ): void {
    if (!canAdministerMinistries(actor.grants, { organizationId, churchId })) {
      throw new ForbiddenException(
        "Sem permissão administrativa de ministérios nesta congregação",
      );
    }
  }

  private assertManageMinistry(
    actor: AuthUser,
    ministry: {
      id: string;
      organizationId: string;
      churchId: string;
      leaderPersonId: string | null;
    },
  ): void {
    if (
      !canManageSpecificMinistry(actor.grants, actor.personId, {
        organizationId: ministry.organizationId,
        churchId: ministry.churchId,
        ministryId: ministry.id,
        leaderPersonId: ministry.leaderPersonId,
      })
    ) {
      throw new ForbiddenException(
        "Sem permissão neste ministério (líder só opera o próprio)",
      );
    }
  }

  private applyPublishStatus(
    data: Record<string, unknown>,
    next: "DRAFT" | "PUBLISHED" | "ARCHIVED",
    current: string,
  ): void {
    if (!["DRAFT", "PUBLISHED", "ARCHIVED"].includes(next)) {
      throw new BadRequestException("publishStatus inválido");
    }
    data.publishStatus = next;
    if (next === "PUBLISHED" && current !== "PUBLISHED") {
      data.publishedAt = new Date();
    }
    if (next === "DRAFT") {
      data.publishedAt = null;
    }
  }

  private async requireMinistry(
    ministryId: string,
    pilot: { organizationId: string; churchId: string },
  ) {
    const ministry = await this.prisma.ministry.findFirst({
      where: {
        id: ministryId,
        organizationId: pilot.organizationId,
        churchId: pilot.churchId,
      },
    });
    if (!ministry) {
      throw new NotFoundException("Ministério não encontrado");
    }
    return ministry;
  }

  private async assertRosterScope(
    actor: AuthUser,
    roster: { ministryId?: string | null; moduleId?: string | null },
    pilot: { organizationId: string; churchId: string },
  ): Promise<void> {
    if (canAdministerMinistries(actor.grants, {
      organizationId: pilot.organizationId,
      churchId: pilot.churchId,
    })) return;
    if (!roster.ministryId) {
      throw new ForbiddenException("Somente administração altera escala sem ministério");
    }
    // Rejeitar membros e grants de outra igreja antes de consultar o ministério.
    if (!canLeadMinistry(actor.grants, {
      organizationId: pilot.organizationId,
      churchId: pilot.churchId,
    })) {
      throw new ForbiddenException("Sem acesso à escala deste ministério");
    }
    const exactGrant = actor.grants.some(grant =>
      grant.roleCode === ROLE_CODES.LIDER_MINISTERIO &&
      grant.organizationId === pilot.organizationId &&
      grant.churchId === pilot.churchId &&
      grant.ministryId === roster.ministryId
    );
    if (exactGrant) {
      await this.enforceModule(actor, roster, pilot);
      return;
    }
    const ministry = await this.requireMinistry(roster.ministryId, pilot);
    this.assertManageMinistry(actor, ministry);
    await this.enforceModule(actor, roster, pilot);
  }

  private async rostersVisibleToActor<T extends { ministryId: string | null; moduleId: string | null }>(
    actor: AuthUser,
    pilot: { organizationId: string; churchId: string },
    isAdmin: boolean,
    rows: T[],
  ): Promise<T[]> {
    const leaders = (this.prisma as unknown as { ministryRosterModuleLeader?: { findMany: (args: unknown) => Promise<Array<{ ministryId: string; moduleId: string }>> } }).ministryRosterModuleLeader;
    if (isAdmin || !actor.personId || !leaders?.findMany) return rows;
    const links = await leaders.findMany({
      where: { personId: actor.personId, churchId: pilot.churchId, organizationId: pilot.organizationId },
      select: { ministryId: true, moduleId: true },
    });
    const ministriesInResults = [...new Set(rows.flatMap(row => row.ministryId ? [row.ministryId] : []))];
    if (!ministriesInResults.length) return rows;
    const ministries = await this.prisma.ministry.findMany({
      where: { id: { in: ministriesInResults }, churchId: pilot.churchId },
      select: { id: true, slug: true, leaderPersonId: true },
    });
    return rows.filter(row => {
      if (!row.ministryId) return true;
      const ministry = ministries.find(item => item.id === row.ministryId);
      const access = resolveRosterAccess({
        churchWide: false,
        ministryLeader: ministry?.leaderPersonId === actor.personId,
        requireAssignment: ministry?.slug === "atmosfera",
        ledModuleIds: links.filter(link => link.ministryId === row.ministryId).map(link => link.moduleId),
      });
      return rosterInScope(row.moduleId, access);
    });
  }

  private async enforceModule(
    actor: AuthUser,
    roster: { ministryId?: string | null; moduleId?: string | null },
    pilot: { organizationId: string; churchId: string },
  ) {
    const leaders = (this.prisma as unknown as { ministryRosterModuleLeader?: { findMany?: unknown } }).ministryRosterModuleLeader;
    if (!roster.ministryId || !leaders?.findMany) return;
    const ministry = await this.requireMinistry(roster.ministryId, pilot);
    await assertRosterModuleAllowed(this.prisma as never, actor, ministry, roster.moduleId, pilot);
  }

  private assertRosterDraft(roster: { status?: string }): void {
    const status = roster.status ?? "DRAFT";
    if (status !== "DRAFT") {
      throw new ConflictException({
        code: "ROSTER_NOT_DRAFT",
        message: "Slots/assignments só podem ser criados em DRAFT",
      });
    }
  }

  private assertRosterNotClosed(roster: { status?: string }): void {
    if ((roster.status ?? "DRAFT") === "CLOSED") {
      throw new ConflictException({
        code: "ROSTER_CLOSED",
        message: "Escala CLOSED não aceita alterações de assignment",
      });
    }
  }

  private assertNotSubstituted(assignment: { status: string }) {
    if (assignment.status === "SUBSTITUTED") {
      throw new ConflictException({
        code: "ALREADY_SUBSTITUTED",
        message: "Esta atribuição já foi substituída.",
      });
    }
  }

  private async requirePerson(personId: string, organizationId: string) {
    const person = await this.prisma.person.findFirst({
      where: { id: personId, organizationId },
      select: { id: true },
    });
    if (!person) {
      throw new BadRequestException("Pessoa não encontrada neste escopo");
    }
    return person;
  }

  private async requireRoster(
    rosterId: string,
    pilot: { organizationId: string; churchId: string },
  ) {
    const roster = await this.prisma.roster.findFirst({
      where: {
        id: rosterId,
        organizationId: pilot.organizationId,
        churchId: pilot.churchId,
      },
    });
    if (!roster) {
      throw new NotFoundException("Escala não encontrada");
    }
    return roster;
  }

  private async requireAssignmentInChurch(
    assignmentId: string,
    pilot: { organizationId: string; churchId: string },
    db: Pick<Prisma.TransactionClient, "rosterAssignment"> = this.prisma,
  ) {
    const assignment = await db.rosterAssignment.findFirst({
      where: { id: assignmentId },
      include: {
        slot: {
          include: { roster: true },
        },
      },
    });
    if (
      !assignment ||
      assignment.slot.roster.organizationId !== pilot.organizationId ||
      assignment.slot.roster.churchId !== pilot.churchId
    ) {
      throw new NotFoundException("Atribuição de escala não encontrada");
    }
    return {
      assignment,
      slot: assignment.slot,
      roster: assignment.slot.roster,
    };
  }

  private toMinistryDto(row: {
    id: string;
    organizationId: string;
    churchId: string;
    name: string;
    slug: string;
    leaderPersonId: string | null;
    description?: string | null;
    coverImageUrl?: string | null;
    galleryUrls?: string[];
    scheduleText?: string | null;
    leadershipPublic?: unknown;
    participationInfo?: string | null;
    visibility?: string;
    publishStatus?: string;
    publishedAt?: Date | null;
    createdAt: Date;
    updatedAt: Date;
  }) {
    return {
      id: row.id,
      organizationId: row.organizationId,
      churchId: row.churchId,
      name: row.name,
      slug: row.slug,
      leaderPersonId: row.leaderPersonId,
      description: row.description ?? null,
      coverImageUrl: row.coverImageUrl ?? null,
      galleryUrls: row.galleryUrls ?? [],
      scheduleText: row.scheduleText ?? null,
      leadershipPublic: sanitizeLeadership(
        (row.leadershipPublic as LeadershipPublicEntry[] | null) ?? null,
      ),
      participationInfo: row.participationInfo ?? null,
      visibility: row.visibility ?? "INTERNAL",
      publishStatus: row.publishStatus ?? "DRAFT",
      publishedAt: row.publishedAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private toRosterDto(row: {
    id: string;
    organizationId: string;
    churchId: string;
    ministryId: string | null;
    moduleId?: string | null;
    portalEventId?: string | null;
    title: string;
    serviceAt: Date;
    status: string;
    createdAt: Date;
    updatedAt: Date;
  }) {
    return {
      id: row.id,
      organizationId: row.organizationId,
      churchId: row.churchId,
      ministryId: row.ministryId,
      ...(row.moduleId ? { moduleId: row.moduleId } : {}),
      ...(row.portalEventId ? { portalEventId: row.portalEventId } : {}),
      title: row.title,
      serviceAt: row.serviceAt.toISOString(),
      status: row.status,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private toSlotDto(slot: PositionLocation & {
    id: string;
    rosterId: string;
    roleLabel: string;
    requiresCouple: boolean;
    sortOrder: number;
    requiredQualification?: string | null;
  }) {
    return {
      id: slot.id,
      rosterId: slot.rosterId,
      roleLabel: slot.roleLabel,
      sector: slot.sector ?? null,
      zone: slot.zone ?? null,
      side: slot.side ?? null,
      requiresCouple: slot.requiresCouple,
      requiredQualification: slot.requiredQualification ?? null,
      sortOrder: slot.sortOrder,
    };
  }

  private toAssignmentDto(row: {
    id: string;
    slotId: string;
    personId: string;
    partnerPersonId: string | null;
    status: string;
    substituteForId: string | null;
    confirmedAt: Date | null;
    declinedAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
  }) {
    return {
      id: row.id,
      slotId: row.slotId,
      personId: row.personId,
      partnerPersonId: row.partnerPersonId,
      status: row.status,
      substituteForId: row.substituteForId,
      confirmedAt: row.confirmedAt?.toISOString() ?? null,
      declinedAt: row.declinedAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }
}

function sanitizeGallery(urls: string[] | undefined): string[] {
  if (!urls) return [];
  return urls
    .map((u) => (typeof u === "string" ? u.trim() : ""))
    .filter(Boolean)
    .slice(0, 24);
}

function sanitizeLeadership(
  entries: LeadershipPublicEntry[] | null | undefined,
): LeadershipPublicEntry[] {
  if (!entries?.length) return [];
  return entries
    .map((e) => ({
      displayName: String(e?.displayName ?? "").trim(),
      roleTitle: String(e?.roleTitle ?? "").trim(),
    }))
    .filter((e) => e.displayName && e.roleTitle)
    .slice(0, 20);
}
