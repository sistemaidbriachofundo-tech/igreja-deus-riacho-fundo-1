import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { canAdministerMinistries, canManageSpecificMinistry, louvorPositionRules } from "@idbrf/shared";
import type { Prisma } from "@prisma/client";
import type { AuthUser } from "../auth/types/auth-user";
import { PrismaService } from "../prisma/prisma.service";
import { PilotService } from "../pilot/pilot.service";
import { leadershipPersonWhere, lockMinistryLeadership } from "../ministries/ministry-leadership";
import { MinistriesService } from "../ministries/ministries.service";
import { PersonalRosterService } from "../rosters/personal-roster.service";
import { canonicalModuleKey } from "../rosters/roster-module-key";
import { loadModuleRepresentation } from "./module-representation";
import { CULT_TYPES, readModuleRules } from "../rosters/roster-operating-rules";
import { positionsForModule } from "../rosters/roster-module-runtime";
import { churchDayKey } from "../rosters/church-day";
import type { MonthDecision } from "../rosters/roster-month-plan";
import {
  FUNCTION_CODES, ORGANIZATION_CONFIG_KEY, PATTERN_CODES, classifyMinistry, defaultOrganizationConfig,
  hasChurchRole, object, parseOrganizationConfig, readOrganizationConfig, sameChurch,
  type OrganizationConfig, type PatternCode, type Scope,
} from "./organization-config";
import {
  initialOrganizationConfig, lockOrganization, resolveFunctionPermissions, serviceOrderPermissions, writeOrganizationConfig,
} from "./organization-access";
import { representedMinistries, representedModuleIdsForLeader } from "./module-representation";

const SUGGESTED_MODULES = [
  { name: "Orquestra", parent: "louvor" },
  { name: "Teatro", parent: "artes" },
  { name: "Dança", parent: "artes" },
  { name: "Mídia", parent: "artes" },
] as const;

function id(value: unknown, label = "Identificador"): string {
  if (typeof value !== "string" || !value.trim() || value.length > 100) {
    throw new BadRequestException(`${label} inválido.`);
  }
  return value.trim();
}

function monthValue(value: unknown): string {
  const month = value === undefined || value === "" ? churchDayKey(new Date()).slice(0, 7) : value;
  if (typeof month !== "string" || !/^20\d{2}-(0[1-9]|1[0-2])$/.test(month)) {
    throw new BadRequestException("Informe o mês no formato AAAA-MM.");
  }
  return month;
}

@Injectable()
export class ChurchOrganizationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pilot: PilotService,
    private readonly rosters: PersonalRosterService,
    private readonly ministries: MinistriesService,
  ) {}

  private async scope(actor: AuthUser): Promise<Scope> {
    const pilot = await this.pilot.getPilotChurch();
    const scope = { organizationId: pilot.organizationId, churchId: pilot.churchId };
    if (!sameChurch(actor, scope)) throw new ForbiddenException("Sem permissão nesta congregação.");
    return scope;
  }

  private async admin(actor: AuthUser) {
    const scope = await this.scope(actor);
    if (!hasChurchRole(actor, scope, ["PLATFORM_ADMIN"])) {
      throw new ForbiddenException("Somente a administração altera a configuração da congregação.");
    }
    return scope;
  }

  async overview(actor: AuthUser) {
    const scope = await this.admin(actor);
    const [{ config, revision }, ministries, history] = await Promise.all([
      readOrganizationConfig(this.prisma, scope),
      this.prisma.ministry.findMany({
        where: scope,
        orderBy: { name: "asc" },
        select: {
          id: true, name: true, slug: true, publishStatus: true,
          leader: { select: { id: true, displayName: true } },
          rosterModules: {
            orderBy: { name: "asc" },
            select: {
              id: true, name: true,
              leaders: { select: { personId: true, person: { select: { displayName: true } } } },
              _count: { select: { memberships: { where: { status: "ATIVO", endedAt: null } } } },
            },
          },
        },
      }),
      this.prisma.systemSettingRevision.findMany({
        where: { catalogKey: ORGANIZATION_CONFIG_KEY, ...scope },
        orderBy: { createdAt: "desc" }, take: 10,
        select: { id: true, createdAt: true, publishedByUserId: true },
      }),
    ]);
    const assigned = [...new Set(FUNCTION_CODES.flatMap(code => config.functions[code].personIds))];
    const people = assigned.length ? await this.prisma.person.findMany({
      where: { id: { in: assigned }, organizationId: scope.organizationId },
      select: { id: true, displayName: true },
    }) : [];
    const displayed = revision ? config : await initialOrganizationConfig(this.prisma, scope);
    const refs = ministries.map(ministry => ({
      id: ministry.id, name: ministry.name, slug: ministry.slug, leaderPersonId: ministry.leader?.id ?? null,
    }));
    const moduleRefs = ministries.flatMap(ministry => ministry.rosterModules.map(module => ({
      id: module.id, name: module.name, ministryId: ministry.id,
    })));
    const represented = representedMinistries(refs, moduleRefs, config);
    const staffed = new Set(ministries.flatMap(ministry =>
      ministry.rosterModules.filter(module => module.leaders.length).map(module => module.id)));
    return {
      config: displayed, revision, people, history,
      defaults: defaultOrganizationConfig(),
      suggestedModules: SUGGESTED_MODULES,
      ministries: ministries.map(ministry => ({
        id: ministry.id, name: ministry.name, slug: ministry.slug,
        archived: ministry.publishStatus === "ARCHIVED",
        leader: ministry.leader,
        classification: classifyMinistry(config, ministry),
        representedBy: represented.get(ministry.id) ?? null,
        modules: ministry.rosterModules.map(module => {
          const leaders = module.leaders.map(leader => ({ id: leader.personId, displayName: leader.person.displayName }));
          const previous = leaders.length || staffed.has(module.id)
            ? null
            : ministries.find(row => represented.get(row.id)?.moduleId === module.id)?.leader ?? null;
          return {
            id: module.id, name: module.name,
            leaders: previous ? [{ id: previous.id, displayName: previous.displayName }] : leaders,
            memberCount: module._count.memberships,
          };
        }),
      })),
    };
  }

  async searchPeople(actor: AuthUser, query: unknown) {
    const scope = await this.scope(actor);
    const admin = canAdministerMinistries(actor.grants, scope);
    const canDelegate = !admin && (await serviceOrderPermissions(this.prisma, actor, scope)).delegate;
    if (!admin && !canDelegate) {
      const [ledMinistry, ledModule] = await Promise.all([
        this.prisma.ministry.count({ where: { ...scope, leaderPersonId: actor.personId } }),
        this.prisma.ministryRosterModuleLeader.count({ where: { ...scope, personId: actor.personId } }),
      ]);
      if (!ledMinistry && !ledModule) throw new ForbiddenException("Sem permissão para buscar pessoas.");
    }
    if (typeof query !== "string" || query.length > 100) throw new BadRequestException("Busca inválida.");
    const q = query.trim();
    if (q.length < 2) return { people: [] };
    const people = await this.prisma.person.findMany({
      where: { AND: [leadershipPersonWhere(scope), { displayName: { contains: q, mode: "insensitive" } }] },
      orderBy: { displayName: "asc" }, take: 20,
      select: { id: true, displayName: true, user: { select: { status: true } } },
    });
    return { people: people.map(person => ({
      id: person.id, displayName: person.displayName, hasAccount: person.user?.status === "ACTIVE",
    })) };
  }

  async saveConfig(actor: AuthUser, body: unknown) {
    const scope = await this.admin(actor);
    const input = object(body);
    const config = parseOrganizationConfig(input.config);
    if (input.revision !== null && typeof input.revision !== "string") {
      throw new BadRequestException("Informe a versão da configuração.");
    }
    await this.prisma.$transaction(async tx => {
      await lockOrganization(tx, scope);
      const current = await readOrganizationConfig(tx, scope);
      if (!current.revision) current.config = await initialOrganizationConfig(tx, scope);
      await this.validateReferences(tx, scope, config, current.config);
      await writeOrganizationConfig(tx, actor, scope, config, input.revision as string | null);
      await this.syncConnection(tx, scope, current.config, config);
    });
    return this.overview(actor);
  }

  private async validateReferences(tx: Prisma.TransactionClient, scope: Scope, config: OrganizationConfig, current: OrganizationConfig) {
    const ministryIds = Object.keys(config.ministries);
    if (ministryIds.length && await tx.ministry.count({ where: { ...scope, id: { in: ministryIds } } }) !== ministryIds.length) {
      throw new BadRequestException("Um dos ministérios não pertence a esta congregação.");
    }
    const moduleIds = Object.keys(config.modules);
    if (moduleIds.length && await tx.ministryRosterModule.count({
      where: { id: { in: moduleIds }, ministry: scope },
    }) !== moduleIds.length) {
      throw new BadRequestException("Um dos módulos não pertence a esta congregação.");
    }
    for (const code of FUNCTION_CODES) {
      const added = config.functions[code].personIds.filter(person => !current.functions[code].personIds.includes(person));
      await this.validateAssignees(tx, scope, added);
    }
  }

  private async validateAssignees(tx: Prisma.TransactionClient, scope: Scope, people: string[]) {
    if (!people.length) return;
    const count = await tx.person.count({
      where: { AND: [leadershipPersonWhere(scope), { id: { in: people } }, { user: { status: "ACTIVE" } }] },
    });
    if (count !== people.length) {
      throw new BadRequestException("Selecione pessoas ativas desta congregação que tenham uma conta ativa.");
    }
  }

  private async syncConnection(tx: Prisma.TransactionClient, scope: Scope, before: OrganizationConfig, after: OrganizationConfig) {
    const previous = before.functions.connection;
    const next = after.functions.connection;
    const track = await tx.discipleshipTrack.findFirst({
      where: { ...scope, code: "conexao" }, include: { stages: true },
    });
    if (!track) return;
    if (previous.trackName !== next.trackName) {
      await tx.discipleshipTrack.update({ where: { id: track.id }, data: { name: next.trackName } });
    }
    for (const stage of next.stages) {
      const old = previous.stages.find(item => item.code === stage.code);
      if (old && old.title === stage.title && old.description === stage.description) continue;
      await tx.discipleshipTrackStage.updateMany({
        where: { trackId: track.id, code: stage.code },
        data: { title: stage.title, description: stage.description || null },
      });
    }
  }

  async initialize(actor: AuthUser, body: unknown) {
    const scope = await this.admin(actor);
    const input = object(body);
    const requested = input.modules;
    if (!Array.isArray(requested) || requested.length > 30) {
      throw new BadRequestException("Informe os módulos que deseja criar.");
    }
    const modules = requested.map(raw => {
      const row = object(raw);
      const name = typeof row.name === "string" ? row.name.trim().replace(/\s+/g, " ") : "";
      if (!name || name.length > 100 || (row.parent !== "louvor" && row.parent !== "artes")) {
        throw new BadRequestException("Informe o nome e o ministério de cada módulo.");
      }
      return { name, parent: row.parent as "louvor" | "artes" };
    });

    const result = await this.prisma.$transaction(async tx => {
      await lockOrganization(tx, scope);
      const current = await readOrganizationConfig(tx, scope);
      if (!current.revision) current.config = await initialOrganizationConfig(tx, scope);
      const config = current.config;
      let createdMinistries = 0;
      let createdModules = 0;
      const parents: Record<string, string> = {};
      for (const parent of ["louvor", "artes"] as const) {
        const existing = await tx.ministry.findUnique({ where: { churchId_slug: { churchId: scope.churchId, slug: parent } } });
        if (existing && existing.organizationId !== scope.organizationId) {
          throw new ForbiddenException("Ministério fora desta organização.");
        }
        const ministry = existing ?? await tx.ministry.create({
          data: {
            ...scope, slug: parent, name: parent === "louvor" ? "Louvor" : "Artes",
            visibility: "INTERNAL", publishStatus: "DRAFT",
          },
        });
        if (!existing) createdMinistries++;
        if (classifyMinistry(config, ministry).kind !== "MINISTRY") {
          throw new ConflictException(`${ministry.name} está classificado como função do sistema. Corrija a classificação antes de continuar.`);
        }
        parents[parent] = ministry.id;
        if (!config.ministries[ministry.id]) {
          config.ministries[ministry.id] = {
            kind: "MINISTRY", pattern: parent === "louvor" ? "LOUVOR" : "ARTES", systemFunction: null,
          };
        }
      }
      for (const item of modules) {
        const ministryId = parents[item.parent];
        const nameKey = canonicalModuleKey(item.name);
        const existing = await tx.ministryRosterModule.findUnique({ where: { ministryId_nameKey: { ministryId, nameKey } } });
        if (existing) continue;
        const pattern = config.patterns[config.ministries[ministryId].pattern];
        const positions = pattern.requiresQualification
          ? (nameKey === "orquestra"
            ? [{ label: "Orquestra", count: 1, couple: false, qualification: "orquestra" }]
            : louvorPositionRules())
          : [{ label: item.name, count: 1, couple: false }];
        await tx.ministryRosterModule.create({
          data: {
            ministryId, name: item.name, nameKey,
            rules: {
              positions: Object.fromEntries(CULT_TYPES.filter(cult => cult !== "special_event").map(cult => [cult, positions])),
              qualifications: {}, couples: [], volunteerIds: [],
            },
          },
        });
        createdModules++;
      }
      await this.adoptPreviousMinistryLeaders(tx, scope, config);
      await writeOrganizationConfig(tx, actor, scope, config, current.revision);
      return { createdMinistries, createdModules };
    });
    return result;
  }

  async createModule(actor: AuthUser, body: unknown) {
    const scope = await this.admin(actor);
    const input = object(body);
    const ministryId = id(input.ministryId, "Ministério");
    const ministry = await this.prisma.ministry.findFirst({ where: { ...scope, id: ministryId } });
    if (!ministry) throw new NotFoundException("Ministério não encontrado.");
    const { config } = await readOrganizationConfig(this.prisma, scope);
    if (classifyMinistry(config, ministry).kind !== "MINISTRY") {
      throw new BadRequestException("Selecione um ministério para criar o módulo.");
    }
    const structure = await loadModuleRepresentation(this.prisma, scope, config);
    if (structure.represented.has(ministry.id)) {
      throw new BadRequestException("Este cadastro agora é um módulo de outro ministério.");
    }
    if (typeof input.name !== "string") throw new BadRequestException("Informe o nome do módulo.");
    return this.ministries.saveRosterModule(actor, ministryId, input.name);
  }

  async setModuleLeaders(actor: AuthUser, moduleId: string, body: unknown) {
    const scope = await this.scope(actor);
    const input = object(body);
    if (!Array.isArray(input.personIds) || input.personIds.length > 20) {
      throw new BadRequestException("Informe até 20 líderes para o módulo.");
    }
    const personIds = [...new Set(input.personIds.map(value => id(value, "Pessoa")))];
    const module = await this.prisma.ministryRosterModule.findFirst({
      where: { id: moduleId, ministry: scope }, include: { ministry: true },
    });
    if (!module) throw new NotFoundException("Módulo não encontrado.");
    if (!canAdministerMinistries(actor.grants, scope) && module.ministry.leaderPersonId !== actor.personId) {
      throw new ForbiddenException("Somente a administração ou a liderança do ministério define líderes de módulo.");
    }
    return this.prisma.$transaction(async tx => {
      const ministry = await lockMinistryLeadership(tx, module.ministryId, scope);
      const existing = await tx.ministryRosterModuleLeader.findMany({ where: { ...scope, moduleId } });
      const previous = existing.map(link => link.personId);
      if (input.expectedPersonIds !== undefined) {
        const expected = input.expectedPersonIds;
        if (!Array.isArray(expected) ||
            expected.length !== previous.length ||
            new Set(expected).size !== previous.length ||
            !previous.every(person => expected.includes(person))) {
          throw new ConflictException("A liderança do módulo mudou. Recarregue antes de salvar.");
        }
      }
      for (const personId of personIds) {
        if (personId === ministry.leaderPersonId) {
          throw new ConflictException("Esta pessoa já lidera o ministério inteiro. Escolha outra pessoa para liderar somente este módulo.");
        }
        const person = await tx.person.findFirst({ where: { id: personId, ...leadershipPersonWhere(scope) }, select: { id: true } });
        if (!person) throw new BadRequestException("Selecione uma pessoa ativa desta congregação.");
      }
      const removed = previous.filter(person => !personIds.includes(person));
      if (removed.length) {
        await tx.ministryRosterModuleLeader.deleteMany({ where: { ...scope, moduleId, personId: { in: removed } } });
      }
      const leaderRole = await tx.role.findUnique({ where: { code: "LIDER_MINISTERIO" }, select: { id: true } });
      if (!leaderRole) throw new ConflictException("O perfil de liderança não está disponível.");

      for (const personId of personIds) {
        await tx.ministryRosterModuleLeader.upsert({
          where: { moduleId_personId: { moduleId, personId } },
          create: { ...scope, ministryId: ministry.id, moduleId, personId },
          update: {},
        });
        await this.ensureModuleMember(tx, scope, ministry.id, moduleId, personId);
        const user = await tx.user.findUnique({ where: { personId }, select: { id: true } });
        if (user) {
          const grant = await tx.grant.findFirst({
            where: { ...scope, userId: user.id, roleId: leaderRole.id, ministryId: ministry.id },
          });
          if (!grant) {
            await tx.grant.create({ data: { ...scope, userId: user.id, roleId: leaderRole.id, ministryId: ministry.id } });
          }
        }
      }
      for (const personId of removed) {
        const remaining = await tx.ministryRosterModuleLeader.count({ where: { ...scope, ministryId: ministry.id, personId } });
        if (remaining || ministry.leaderPersonId === personId) continue;
        const user = await tx.user.findUnique({ where: { personId }, select: { id: true } });
        if (!user) continue;
        await tx.grant.deleteMany({ where: { ...scope, userId: user.id, roleId: leaderRole.id, ministryId: ministry.id } });
        const otherGrants = await tx.grant.count({
          where: {
            userId: user.id,
            AND: [
              { OR: [{ organizationId: scope.organizationId }, { organizationId: null }] },
              { OR: [{ churchId: scope.churchId }, { churchId: null }] },
            ],
          },
        });
        const otherLeadership = await tx.ministry.count({ where: { ...scope, leaderPersonId: personId } });
        if (!otherGrants && !otherLeadership) {
          const member = await tx.role.findUnique({ where: { code: "MEMBRO" }, select: { id: true } });
          if (member) await tx.grant.create({ data: { ...scope, userId: user.id, roleId: member.id } });
        }
      }
      await tx.auditLog.create({
        data: {
          ...scope, actorUserId: actor.userId, action: "ministry.roster_module.leaders",
          resourceType: "ministry_roster_module", resourceId: moduleId,
          metadata: { ministryId: ministry.id, previous, personIds },
        },
      });
      return { moduleId, personIds };
    });
  }

  /** O líder do cadastro anterior passa a liderar o módulo correspondente, sem apagar o cadastro. */
  private async adoptPreviousMinistryLeaders(tx: Prisma.TransactionClient, scope: Scope, config: OrganizationConfig) {
    const ministries = await tx.ministry.findMany({
      where: scope,
      select: { id: true, name: true, slug: true, leaderPersonId: true },
    });
    const modules = await tx.ministryRosterModule.findMany({
      where: { ministry: scope },
      select: { id: true, name: true, ministryId: true, leaders: { select: { personId: true } } },
    });
    const represented = representedMinistries(ministries, modules, config);
    const leaderRole = await tx.role.findUnique({ where: { code: "LIDER_MINISTERIO" }, select: { id: true } });
    for (const ministry of ministries) {
      const match = represented.get(ministry.id);
      if (!match || !ministry.leaderPersonId) continue;
      const module = modules.find(row => row.id === match.moduleId);
      const parent = ministries.find(row => row.id === match.ministryId);
      if (!module || !parent || module.leaders.length || parent.leaderPersonId === ministry.leaderPersonId) continue;
      await tx.ministryRosterModuleLeader.upsert({
        where: { moduleId_personId: { moduleId: module.id, personId: ministry.leaderPersonId } },
        create: { ...scope, ministryId: parent.id, moduleId: module.id, personId: ministry.leaderPersonId },
        update: {},
      });
      await this.ensureModuleMember(tx, scope, parent.id, module.id, ministry.leaderPersonId);
      const user = await tx.user.findUnique({ where: { personId: ministry.leaderPersonId }, select: { id: true } });
      if (user && leaderRole) {
        const grant = await tx.grant.findFirst({
          where: { ...scope, userId: user.id, roleId: leaderRole.id, ministryId: parent.id },
        });
        if (!grant) await tx.grant.create({ data: { ...scope, userId: user.id, roleId: leaderRole.id, ministryId: parent.id } });
      }
      module.leaders.push({ personId: ministry.leaderPersonId });
    }
  }

  private async ensureModuleMember(tx: Prisma.TransactionClient, scope: Scope, ministryId: string, moduleId: string, personId: string) {
    let membership = await tx.ministryMembership.findUnique({ where: { ministryId_personId: { ministryId, personId } } });
    if (membership && (membership.organizationId !== scope.organizationId || membership.churchId !== scope.churchId)) {
      throw new ConflictException("O vínculo desta pessoa pertence a outra congregação.");
    }
    if (membership && (membership.status !== "ATIVO" || membership.endedAt)) {
      throw new ConflictException("O vínculo desta pessoa com o ministério está inativo. Reative-o com a liderança do ministério.");
    }
    if (!membership) {
      membership = await tx.ministryMembership.create({
        data: { ...scope, ministryId, personId, role: "INTEGRANTE", status: "ATIVO", source: "DIRETO" },
      });
    }
    await tx.ministryRosterModuleMembership.upsert({
      where: { membershipId_moduleId: { membershipId: membership.id, moduleId } },
      create: { ...scope, ministryId, membershipId: membership.id, moduleId, personId },
      update: { status: "ATIVO", endedAt: null },
    });
  }

  async myAccess(actor: AuthUser) {
    const scope = await this.scope(actor);
    const { config } = await readOrganizationConfig(this.prisma, scope);
    const ministries = await this.prisma.ministry.findMany({
      where: { ...scope, publishStatus: { not: "ARCHIVED" } },
      select: {
        id: true, name: true, slug: true, leaderPersonId: true,
        rosterModules: {
          orderBy: { name: "asc" },
          select: { id: true, name: true, leaders: { select: { personId: true } } },
        },
      },
      orderBy: { name: "asc" },
    });
    const admin = canAdministerMinistries(actor.grants, scope);
    const represented = representedMinistries(
      ministries,
      ministries.flatMap(ministry => ministry.rosterModules.map(module => ({ id: module.id, name: module.name, ministryId: ministry.id }))),
      config,
    );
    const staffed = new Set(ministries.flatMap(ministry =>
      ministry.rosterModules.filter(module => module.leaders.length).map(module => module.id)));
    const moduleRefs = ministries.flatMap(ministry =>
      ministry.rosterModules.map(module => ({ id: module.id, name: module.name, ministryId: ministry.id })));
    const inherited = new Set<string>();
    for (const ministry of ministries) {
      for (const moduleId of representedModuleIdsForLeader(
        actor.personId, ministry.id, ministries, moduleRefs, represented, staffed,
      )) inherited.add(moduleId);
    }
    const modules = ministries.flatMap(ministry => {
      const classification = classifyMinistry(config, ministry);
      if (classification.kind !== "MINISTRY" || represented.has(ministry.id)) return [];
      const whole = admin || ministry.leaderPersonId === actor.personId;
      const legacy = !ministry.leaderPersonId && !ministry.rosterModules.some(module => module.leaders.length > 0) &&
        canManageSpecificMinistry(actor.grants, actor.personId, {
          ...scope, ministryId: ministry.id, leaderPersonId: null,
        });
      return ministry.rosterModules.flatMap(module => {
        const leadsModule = module.leaders.some(leader => leader.personId === actor.personId) || inherited.has(module.id);
        if (!whole && !legacy && !leadsModule) return [];
        return [{
          id: module.id, name: module.name, ministryId: ministry.id, ministryName: ministry.name,
          pattern: config.patterns[config.modules[module.id]?.pattern ?? classification.pattern].label,
          moduleOnly: !whole && !legacy,
        }];
      });
    });
    const functions = await resolveFunctionPermissions(this.prisma, actor, scope);
    return {
      modules, functions,
      ...(functions.events ? { eventsDefaultTicketPolicy: config.functions.events.defaultTicketPolicy } : {}),
      ...(functions.service_order.read ? {
        serviceOrderLimits: {
          maxItems: config.functions.service_order.maxItems,
          maxItemMinutes: config.functions.service_order.maxItemMinutes,
        },
      } : {}),
    };
  }

  private async moduleAccess(actor: AuthUser, moduleId: string) {
    const scope = await this.scope(actor);
    const module = await this.prisma.ministryRosterModule.findFirst({
      where: { id: moduleId, ministry: scope },
      include: {
        ministry: true,
        leaders: { select: { personId: true, person: { select: { displayName: true } } } },
      },
    });
    if (!module) throw new NotFoundException("Módulo não encontrado.");
    const { config, revision } = await readOrganizationConfig(this.prisma, scope);
    const ministry = module.ministry;
    const classification = classifyMinistry(config, ministry);
    const patternCode = config.modules[module.id]?.pattern ?? classification.pattern;
    const pattern = config.patterns[patternCode];
    const admin = hasChurchRole(actor, scope, ["PLATFORM_ADMIN"]);
    const whole = canAdministerMinistries(actor.grants, scope) || ministry.leaderPersonId === actor.personId;
    const structure = await loadModuleRepresentation(this.prisma, scope, config);
    const staffed = new Set(module.leaders.map(leader => leader.personId).length ? [module.id] : []);
    const leads = module.leaders.some(leader => leader.personId === actor.personId) ||
      representedModuleIdsForLeader(actor.personId, ministry.id, structure.ministries, structure.modules, structure.represented, staffed).includes(module.id);
    const legacy = !ministry.leaderPersonId && !leads &&
      !(await this.prisma.ministryRosterModuleLeader.count({ where: { ...scope, ministryId: ministry.id, personId: actor.personId } })) &&
      canManageSpecificMinistry(actor.grants, actor.personId, { ...scope, ministryId: ministry.id, leaderPersonId: null });
    if (!whole && !legacy && !leads) throw new ForbiddenException("Sem permissão neste módulo.");
    if (!whole && (ministry.publishStatus === "ARCHIVED" || classification.kind !== "MINISTRY")) {
      throw new ForbiddenException("Este módulo não está disponível.");
    }
    const full = whole || legacy;
    return {
      scope, module, ministry, config, revision, patternCode, pattern,
      permissions: {
        admin,
        wholeMinistry: full,
        manageLeaders: canAdministerMinistries(actor.grants, scope) || ministry.leaderPersonId === actor.personId,
        manageTeam: full || pattern.moduleLeadersManageTeam,
        prepareRoster: full || pattern.moduleLeadersPrepare,
        publishRoster: full || pattern.moduleLeadersPublish,
        editRules: full,
      },
    };
  }

  async moduleDetail(actor: AuthUser, moduleId: string, monthInput?: unknown) {
    const access = await this.moduleAccess(actor, moduleId);
    const month = monthValue(monthInput);
    const { scope, module } = access;
    const start = new Date(`${month}-01T00:00:00-03:00`);
    const [year, number] = month.split("-").map(Number);
    const end = new Date(Date.UTC(year, number, 1, 3));
    const [members, rosters] = await Promise.all([
      this.prisma.ministryRosterModuleMembership.findMany({
        where: {
          ...scope, moduleId, status: "ATIVO", endedAt: null,
          person: { status: "ACTIVE" }, membership: { status: "ATIVO", endedAt: null },
        },
        select: { personId: true, person: { select: { displayName: true } } },
        orderBy: { person: { displayName: "asc" } },
      }),
      this.prisma.roster.findMany({
        where: { ...scope, ministryId: module.ministryId, moduleId, serviceAt: { gte: start, lt: end } },
        orderBy: { serviceAt: "asc" },
        select: {
          id: true, title: true, serviceAt: true, status: true, serviceType: true,
          slots: {
            orderBy: { sortOrder: "asc" },
            select: {
              id: true, roleLabel: true, requiresCouple: true, requiredQualification: true,
              assignments: {
                where: { status: { in: ["PENDING", "CONFIRMED"] } },
                select: {
                  id: true, personId: true, status: true,
                  person: { select: { displayName: true } },
                  partnerPersonId: true,
                },
              },
            },
          },
        },
      }),
    ]);
    const rules = readModuleRules(module.rules);
    const volunteerIds = members.map(member => member.personId);
    const raw = module.rules && typeof module.rules === "object" && !Array.isArray(module.rules)
      ? module.rules as Record<string, unknown> : {};
    return {
      id: module.id, name: module.name,
      ministry: { id: access.ministry.id, name: access.ministry.name },
      updatedAt: module.updatedAt.toISOString(),
      pattern: access.pattern,
      patternCode: access.patternCode,
      override: access.config.modules[module.id] ?? { pattern: null, manual: null },
      permissions: access.permissions,
      leaders: module.leaders.map(leader => ({ id: leader.personId, displayName: leader.person.displayName })),
      members: members.map(member => ({ id: member.personId, displayName: member.person.displayName })),
      rules: {
        ...rules, volunteerIds,
        positions: Object.fromEntries(CULT_TYPES.map(cult => [
          cult, positionsForModule(module.name, cult, module.rules, { louvor: access.pattern.requiresQualification, explicit: true }),
        ])),
        minIntervalDays: access.pattern.overrideModuleLimits || raw.minIntervalDays === undefined
          ? (access.revision ? access.pattern.minIntervalDays : rules.minIntervalDays) : rules.minIntervalDays,
        maxMonthlyAssignments: access.pattern.overrideModuleLimits || raw.maxMonthlyAssignments === undefined
          ? (access.revision ? access.pattern.maxMonthlyAssignments : rules.maxMonthlyAssignments) : rules.maxMonthlyAssignments,
      },
      month,
      rosters: rosters.map(roster => ({
        ...roster, serviceAt: roster.serviceAt.toISOString(),
        slots: roster.slots.map(slot => ({
          ...slot,
          assignments: slot.assignments.map(assignment => ({
            id: assignment.id, personId: assignment.personId, status: assignment.status,
            name: assignment.person.displayName, partnerPersonId: assignment.partnerPersonId,
          })),
        })),
      })),
    };
  }

  async changeMember(actor: AuthUser, moduleId: string, body: unknown) {
    const access = await this.moduleAccess(actor, moduleId);
    if (!access.permissions.manageTeam) throw new ForbiddenException("Sem permissão para alterar a equipe deste módulo.");
    const input = object(body);
    const personId = id(input.personId, "Pessoa");
    if (input.action !== "add" && input.action !== "remove") throw new BadRequestException("Ação inválida.");
    const { scope, ministry } = access;
    await this.prisma.$transaction(async tx => {
      await lockMinistryLeadership(tx, ministry.id, scope);
      const module = await tx.ministryRosterModule.findUniqueOrThrow({ where: { id: moduleId } });
      const raw = module.rules && typeof module.rules === "object" && !Array.isArray(module.rules)
        ? { ...module.rules as Record<string, unknown> } : {};
      if (input.action === "add") {
        const person = await tx.person.findFirst({ where: { id: personId, ...leadershipPersonWhere(scope) }, select: { id: true } });
        if (!person) throw new BadRequestException("Selecione uma pessoa ativa desta congregação.");
        await this.ensureModuleMember(tx, scope, ministry.id, moduleId, personId);
        if (Array.isArray(raw.volunteerIds)) raw.volunteerIds = [...new Set([...raw.volunteerIds, personId])];
      } else {
        if (access.module.leaders.some(leader => leader.personId === personId)) {
          throw new ConflictException("Retire esta pessoa da liderança do módulo antes de removê-la da equipe.");
        }
        await tx.ministryRosterModuleMembership.updateMany({
          where: { ...scope, moduleId, personId, status: "ATIVO" },
          data: { status: "ENCERRADO", endedAt: new Date() },
        });
        const rules = readModuleRules(raw);
        raw.qualifications = Object.fromEntries(Object.entries(rules.qualifications).map(([key, people]) => [
          key, people.filter(person => person !== personId),
        ]));
        raw.couples = rules.couples.filter(pair => !pair.includes(personId));
        if (Array.isArray(raw.volunteerIds)) raw.volunteerIds = raw.volunteerIds.filter(person => person !== personId);
      }
      await tx.ministryRosterModule.update({ where: { id: moduleId }, data: { rules: raw as Prisma.InputJsonValue } });
      await tx.auditLog.create({
        data: {
          ...scope, actorUserId: actor.userId,
          action: input.action === "add" ? "ministry.roster_module.member.add" : "ministry.roster_module.member.remove",
          resourceType: "ministry_roster_module", resourceId: moduleId,
          metadata: { ministryId: ministry.id, personId },
        },
      });
    });
    return { changed: true };
  }

  async saveModule(actor: AuthUser, moduleId: string, body: unknown) {
    const access = await this.moduleAccess(actor, moduleId);
    if (!access.permissions.editRules && !access.permissions.manageTeam) {
      throw new ForbiddenException("Sem permissão para alterar este módulo.");
    }
    const input = object(body);
    const { scope, ministry } = access;
    await this.prisma.$transaction(async tx => {
      await lockOrganization(tx, scope);
      await lockMinistryLeadership(tx, ministry.id, scope);
      const module = await tx.ministryRosterModule.findUniqueOrThrow({ where: { id: moduleId } });
      if (typeof input.expectedUpdatedAt !== "string" || input.expectedUpdatedAt !== module.updatedAt.toISOString()) {
        throw new ConflictException("O módulo foi alterado por outra pessoa. Recarregue antes de salvar.");
      }
      const team = await tx.ministryRosterModuleMembership.findMany({
        where: { ...scope, moduleId, status: "ATIVO", endedAt: null, person: { status: "ACTIVE" }, membership: { status: "ATIVO", endedAt: null } },
        select: { personId: true },
      });
      const requested = object(input.rules);
      const rules = readModuleRules({ ...requested, volunteerIds: team.map(member => member.personId) });
      const previous = readModuleRules(module.rules);
      if (!access.permissions.editRules) {
        const restricted = ["minIntervalDays", "maxMonthlyAssignments", "substituteInviteLimit", "substituteInviteHours"] as const;
        const currentPattern = access.pattern;
        const raw = module.rules && typeof module.rules === "object" ? module.rules as Record<string, unknown> : {};
        const effective = {
          minIntervalDays: currentPattern.overrideModuleLimits || raw.minIntervalDays === undefined
            ? (access.revision ? currentPattern.minIntervalDays : previous.minIntervalDays) : previous.minIntervalDays,
          maxMonthlyAssignments: currentPattern.overrideModuleLimits || raw.maxMonthlyAssignments === undefined
            ? (access.revision ? currentPattern.maxMonthlyAssignments : previous.maxMonthlyAssignments) : previous.maxMonthlyAssignments,
          substituteInviteLimit: previous.substituteInviteLimit,
          substituteInviteHours: previous.substituteInviteHours,
        };
        if (restricted.some(key => rules[key] !== effective[key])) {
          throw new ForbiddenException("Somente a administração ou a liderança do ministério altera os limites da escala.");
        }
      }
      const raw = module.rules && typeof module.rules === "object" && !Array.isArray(module.rules)
        ? module.rules as Record<string, unknown> : {};
      const stored: Record<string, unknown> = { ...raw, ...rules };
      if (!access.permissions.editRules) {
        for (const key of ["minIntervalDays", "maxMonthlyAssignments"]) {
          if (raw[key] === undefined) delete stored[key];
          else stored[key] = raw[key];
        }
      }
      if (access.pattern.requiresQualification) {
        for (const cult of CULT_TYPES) {
          if ((rules.positions[cult] ?? []).some(position => position.count > 0 && !position.qualification)) {
            throw new BadRequestException("Este padrão de escala exige uma habilitação para cada função.");
          }
        }
      }
      await tx.ministryRosterModule.update({ where: { id: moduleId }, data: { rules: stored as Prisma.InputJsonValue } });

      if (input.override !== undefined) {
        if (!access.permissions.admin) throw new ForbiddenException("Somente a administração altera o padrão de escala do módulo.");
        const override = object(input.override);
        if (override.pattern !== null && !PATTERN_CODES.includes(override.pattern as PatternCode)) {
          throw new BadRequestException("Padrão de escala inválido.");
        }
        if (override.manual !== null && typeof override.manual !== "boolean") {
          throw new BadRequestException("Modo de preenchimento inválido.");
        }
        const current = await readOrganizationConfig(tx, scope);
        if (!current.revision) current.config = await initialOrganizationConfig(tx, scope);
        current.config.modules[moduleId] = {
          pattern: override.pattern as PatternCode | null,
          manual: override.manual as boolean | null,
        };
        await writeOrganizationConfig(tx, actor, scope, current.config, current.revision);
      }
      await tx.auditLog.create({
        data: {
          ...scope, actorUserId: actor.userId, action: "ministry.roster_module.rules",
          resourceType: "ministry_roster_module", resourceId: moduleId,
          metadata: { ministryId: ministry.id },
        },
      });
    });
    return { changed: true };
  }

  async preview(actor: AuthUser, moduleId: string, body: unknown) {
    const access = await this.moduleAccess(actor, moduleId);
    if (!access.permissions.prepareRoster) throw new ForbiddenException("Sem permissão para preparar a escala deste módulo.");
    const input = object(body);
    return this.rosters.monthlySimulation(actor, access.ministry.id, {
      month: monthValue(input.month), moduleId, decisions: this.decisions(input.decisions),
    });
  }

  async saveRoster(actor: AuthUser, moduleId: string, body: unknown) {
    const access = await this.moduleAccess(actor, moduleId);
    if (!access.permissions.prepareRoster) throw new ForbiddenException("Sem permissão para preparar a escala deste módulo.");
    const input = object(body);
    if (typeof input.fingerprint !== "string" || !input.fingerprint) throw new BadRequestException("Gere uma prévia antes de salvar.");
    return this.rosters.saveMonth(actor, access.ministry.id, monthValue(input.month), {
      moduleId, fingerprint: input.fingerprint, decisions: this.decisions(input.decisions),
    });
  }

  async publishRoster(actor: AuthUser, moduleId: string, rosterId: string) {
    const access = await this.moduleAccess(actor, moduleId);
    if (!access.permissions.publishRoster) throw new ForbiddenException("Sem permissão para publicar a escala deste módulo.");
    const roster = await this.prisma.roster.findFirst({
      where: { ...access.scope, id: rosterId, moduleId, ministryId: access.ministry.id }, select: { id: true },
    });
    if (!roster) throw new NotFoundException("Escala não encontrada neste módulo.");
    return this.ministries.publishRoster(actor, rosterId);
  }

  private decisions(value: unknown): MonthDecision[] | undefined {
    if (value === undefined) return undefined;
    if (!Array.isArray(value) || value.length > 1000) throw new BadRequestException("Decisões de escala inválidas.");
    return value.map(raw => {
      const row = object(raw);
      return {
        slotId: typeof row.slotId === "string" && row.slotId.length <= 500 ? row.slotId : id(row.slotId),
        personId: row.personId == null ? null : id(row.personId, "Pessoa"),
        ...(row.partnerPersonId ? { partnerPersonId: id(row.partnerPersonId, "Pessoa") } : {}),
        ...(row.locked === true ? { locked: true } : {}),
      };
    });
  }

  async serviceOrderDelegation(actor: AuthUser) {
    const scope = await this.scope(actor);
    const permissions = await serviceOrderPermissions(this.prisma, actor, scope);
    if (!permissions.delegate) throw new ForbiddenException("Somente o pastor ou a administração libera a Ordem do Culto.");
    const { config, revision } = await readOrganizationConfig(this.prisma, scope);
    const people = await this.prisma.person.findMany({
      where: { id: { in: config.functions.service_order.personIds }, organizationId: scope.organizationId },
      select: { id: true, displayName: true },
    });
    return { revision, people };
  }

  async setServiceOrderDelegation(actor: AuthUser, body: unknown) {
    const scope = await this.scope(actor);
    const permissions = await serviceOrderPermissions(this.prisma, actor, scope);
    if (!permissions.delegate) throw new ForbiddenException("Somente o pastor ou a administração libera a Ordem do Culto.");
    const input = object(body);
    if (!Array.isArray(input.personIds) || input.personIds.length > 100) throw new BadRequestException("Lista de pessoas inválida.");
    const personIds = [...new Set(input.personIds.map(value => id(value, "Pessoa")))];
    if (input.revision !== null && typeof input.revision !== "string") throw new BadRequestException("Informe a versão da configuração.");
    await this.prisma.$transaction(async tx => {
      await lockOrganization(tx, scope);
      const current = await readOrganizationConfig(tx, scope);
      if (!current.revision) current.config = await initialOrganizationConfig(tx, scope);
      const added = personIds.filter(person => !current.config.functions.service_order.personIds.includes(person));
      await this.validateAssignees(tx, scope, added);
      current.config.functions.service_order.personIds = personIds;
      await writeOrganizationConfig(tx, actor, scope, current.config, input.revision as string | null);
    });
    return this.serviceOrderDelegation(actor);
  }
}


