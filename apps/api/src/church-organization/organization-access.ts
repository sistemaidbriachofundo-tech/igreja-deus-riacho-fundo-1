import { ConflictException } from "@nestjs/common";
import { effectiveSettingValue } from "@idbrf/shared";
import type { Prisma } from "@prisma/client";
import type { AuthUser } from "../auth/types/auth-user";
import { leadershipPersonWhere } from "../ministries/ministry-leadership";
import {
  FUNCTION_CODES, ORGANIZATION_CONFIG_KEY, classifyMinistry, defaultOrganizationConfig, hasChurchRole, hasFunctionRole,
  readOrganizationConfig, sameChurch,
  type FunctionCode, type OrganizationConfig, type Scope,
} from "./organization-config";

export type ServiceOrderAction = "read" | "write" | "approve" | "publish" | "revise" | "configure";

export interface FunctionPermissions {
  service_order: Record<ServiceOrderAction, boolean> & { delegate: boolean };
  events: boolean;
  connection: boolean;
  labels: Record<FunctionCode, string>;
}

type AccessDb = {
  person?: { findFirst: (args: never) => Promise<unknown> };
};

export async function delegatedPerson(
  db: unknown, config: OrganizationConfig, code: FunctionCode, actor: AuthUser, scope: Scope,
): Promise<boolean> {
  const fn = config.functions[code];
  if (!fn.enabled || !sameChurch(actor, scope) || !actor.personId || !fn.personIds.includes(actor.personId)) return false;
  if (actor.grants.some(grant => grant.roleCode === "CONVIDADO")) return false;
  const person = (db as AccessDb).person;
  if (!person?.findFirst) return false;
  return Boolean(await person.findFirst({
    where: {
      id: actor.personId,
      ...leadershipPersonWhere(scope),
      user: { id: actor.userId, status: "ACTIVE" },
    },
    select: { id: true },
  } as never));
}

export async function functionAccess(db: unknown, code: FunctionCode, actor: AuthUser, scope: Scope) {
  const { config } = await readOrganizationConfig(db, scope);
  return {
    config,
    allowed: hasFunctionRole(config, code, actor, scope) || await delegatedPerson(db, config, code, actor, scope),
  };
}

export async function serviceOrderPermissions(db: unknown, actor: AuthUser, scope: Scope): Promise<FunctionPermissions["service_order"]> {
  const { config } = await readOrganizationConfig(db, scope);
  return orderPermissions(db, config, actor, scope);
}

async function orderPermissions(db: unknown, config: OrganizationConfig, actor: AuthUser, scope: Scope): Promise<FunctionPermissions["service_order"]> {
  const pastor = hasChurchRole(actor, scope, ["PASTOR"]);
  const admin = hasChurchRole(actor, scope, ["PLATFORM_ADMIN"]);
  const allowed = hasFunctionRole(config, "service_order", actor, scope) || await delegatedPerson(db, config, "service_order", actor, scope);
  const rules = config.functions.service_order;
  return {
    read: pastor || admin || allowed,
    write: pastor || allowed,
    approve: pastor || (allowed && rules.delegatesCanApprove),
    publish: pastor || (allowed && rules.delegatesCanPublish),
    revise: pastor || (allowed && rules.delegatesCanRevise),
    configure: pastor || admin || (allowed && rules.delegatesCanConfigure),
    delegate: admin || (pastor && rules.pastorCanDelegate),
  };
}

export async function resolveFunctionPermissions(db: unknown, actor: AuthUser, scope: Scope): Promise<FunctionPermissions> {
  const { config } = await readOrganizationConfig(db, scope);
  const allowed = async (code: FunctionCode) =>
    hasFunctionRole(config, code, actor, scope) || delegatedPerson(db, config, code, actor, scope);
  const [service_order, events, connection] = await Promise.all([
    orderPermissions(db, config, actor, scope), allowed("events"), allowed("connection"),
  ]);
  return {
    service_order, events, connection,
    labels: Object.fromEntries(FUNCTION_CODES.map(code => [code, config.functions[code].label])) as Record<FunctionCode, string>,
  };
}

export async function lockOrganization(tx: Prisma.TransactionClient, scope: Scope) {
  // Serializa alterações da configuração desta congregação.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"organization:" + scope.churchId}))`;
}

export async function writeOrganizationConfig(
  tx: Prisma.TransactionClient,
  actor: AuthUser,
  scope: Scope,
  config: OrganizationConfig,
  expectedRevision?: string | null,
) {
  await lockOrganization(tx, scope);
  const current = await readOrganizationConfig(tx, scope);
  if (expectedRevision !== undefined && current.revision !== expectedRevision) {
    throw new ConflictException("A configuração foi alterada por outra pessoa. Recarregue antes de salvar.");
  }
  await tx.systemSettingCatalog.upsert({
    where: { key: ORGANIZATION_CONFIG_KEY },
    create: {
      key: ORGANIZATION_CONFIG_KEY,
      title: "Ministérios, módulos e funções do sistema",
      description: "Estrutura da congregação e regras operacionais.",
      valueType: "json",
      scopeKind: "CHURCH",
      defaultJson: {},
      devJson: {},
    },
    update: {},
  });
  const now = new Date();
  await tx.systemSettingRevision.updateMany({
    where: { catalogKey: ORGANIZATION_CONFIG_KEY, organizationId: scope.organizationId, churchId: scope.churchId, lifecycle: "PUBLISHED" },
    data: { lifecycle: "RETIRED", effectiveUntil: now },
  });
  const revision = await tx.systemSettingRevision.create({
    data: {
      catalogKey: ORGANIZATION_CONFIG_KEY,
      organizationId: scope.organizationId,
      churchId: scope.churchId,
      scopeKind: "CHURCH",
      lifecycle: "PUBLISHED",
      valueJson: config as unknown as Prisma.InputJsonValue,
      effectiveFrom: now,
      draftedByUserId: actor.userId,
      publishedByUserId: actor.userId,
    },
  });
  await tx.auditLog.create({
    data: {
      actorUserId: actor.userId,
      action: "organization.config.publish",
      resourceType: "system_setting",
      resourceId: revision.id,
      organizationId: scope.organizationId,
      churchId: scope.churchId,
      metadata: { previousRevision: current.revision },
    },
  });
  return revision.id;
}

/** Preserva os valores já publicados antes da primeira configuração unificada. */
export async function initialOrganizationConfig(db: Prisma.TransactionClient, scope: Scope): Promise<OrganizationConfig> {
  const config = defaultOrganizationConfig();
  const now = new Date();
  const ministries = await db.ministry.findMany({
    where: { organizationId: scope.organizationId, churchId: scope.churchId, slug: { startsWith: "louvor" } },
    select: { id: true, name: true, slug: true },
  });
  if (ministries.length) {
    const revisions = await db.systemSettingRevision.findMany({
      where: {
        catalogKey: "rosters.louvor.week_block", organizationId: scope.organizationId,
        lifecycle: "PUBLISHED", scopeKind: "MINISTRY", scopeId: { in: ministries.map(item => item.id) },
      },
    });
    for (const ministry of ministries) {
      const effective = effectiveSettingValue({
        devValue: null, at: now.toISOString(),
        revisions: revisions.filter(row => row.scopeId === ministry.id && row.effectiveFrom).map(row => ({
          id: row.id, value: row.valueJson,
          effectiveFrom: row.effectiveFrom!.toISOString(), effectiveUntil: row.effectiveUntil?.toISOString() ?? null,
        })),
      });
      if (typeof effective.value === "boolean") {
        config.ministries[ministry.id] = { ...classifyMinistry(config, ministry), weekBlock: effective.value };
      }
    }
  }
  const track = await db.discipleshipTrack.findFirst({
    where: { organizationId: scope.organizationId, churchId: scope.churchId, code: "conexao" },
    include: { stages: true },
  });
  if (track) {
    config.functions.connection.trackName = track.name;
    config.functions.connection.stages = config.functions.connection.stages.map(stage => {
      const existing = track.stages.find(item => item.code === stage.code);
      return existing ? { ...stage, title: existing.title, description: existing.description ?? "" } : stage;
    });
  }
  return config;
}
