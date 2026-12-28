import "reflect-metadata";
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { APP_GUARD, Reflector } from "@nestjs/core";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { PrismaClient } from "@prisma/client";
import type { AuthUser } from "../auth/types/auth-user";
import { effectiveMinistryGrants, leadershipPersonSelect } from "../auth/ministry-leadership-access";
import { RolesGuard } from "../auth/guards/roles.guard";
import { DiscipleshipController } from "../discipleship/discipleship.controller";
import { DiscipleshipService } from "../discipleship/discipleship.service";
import { EventsController } from "../events/events.controller";
import { EventsService } from "../events/events.service";
import { MinistriesService } from "../ministries/ministries.service";
import { MinistryMembershipGateService } from "../ministries/membership/ministry-membership-gate.service";
import { PersonalRosterService } from "../rosters/personal-roster.service";
import { ServiceOrderPlannerService } from "../service-orders/service-order-planner.service";
import { ServiceOrdersController } from "../service-orders/service-orders.controller";
import { ServiceOrdersService } from "../service-orders/service-orders.service";
import { ChurchOrganizationController } from "./church-organization.controller";
import { ChurchOrganizationService } from "./church-organization.service";
import { resolveFunctionPermissions } from "./organization-access";
import type { OrganizationConfig, Scope } from "./organization-config";

function localDatabase(): boolean {
  if (process.env.RUN_ORGANIZATION_FUNCTIONAL !== "1") return false;
  try {
    const url = new URL(process.env.DATABASE_URL ?? "");
    return ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  } catch {
    return false;
  }
}

type Name = "admin" | "pastor" | "leader" | "ana" | "bruno" | "carla" | "member" | "outsider";
// As respostas HTTP variam conforme a rota exercitada.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;

(localDatabase() ? describe : describe.skip)("Organização da congregação: API HTTP e PostgreSQL", () => {
  jest.setTimeout(60000);
  const suffix = randomUUID().slice(0, 8);
  const month = "2028-03";
  let prisma: PrismaClient;
  let app: INestApplication;
  let base: string;
  let scope: Scope;
  let foreign: Scope;
  let arts: string;
  let louvor: string;
  let theater: string;
  let dance: string;
  let orchestra: string;
  let legacy: string;
  let trackId: string;
  const people = {} as Record<Name, { personId: string; userId: string; email: string }>;
  let ministries: MinistriesService;
  let gate: MinistryMembershipGateService;
  let rosters: PersonalRosterService;

  async function actor(name: Name): Promise<AuthUser> {
    const entry = people[name];
    const person = await prisma.person.findUniqueOrThrow({
      where: { id: entry.personId }, select: leadershipPersonSelect,
    });
    const grants = await prisma.grant.findMany({
      where: { userId: entry.userId }, include: { role: true, ministry: true },
    });
    const own = name === "outsider" ? foreign : scope;
    const user: AuthUser = {
      ...entry, ...own, grants: effectiveMinistryGrants(entry.personId, grants, person),
    };
    if (name !== "outsider") user.systemFunctions = { ...scope, ...await resolveFunctionPermissions(prisma, user, scope) };
    return user;
  }

  async function request(name: Name | null, method: string, path: string, body?: unknown): Promise<{ status: number; body: Json }> {
    const response = await fetch(base + path, {
      method,
      headers: {
        ...(name ? { "x-test-user": name } : {}),
        ...(body !== undefined ? { "content-type": "application/json" } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    let parsed: Json = text;
    try { parsed = text ? JSON.parse(text) : null; } catch { /* resposta não JSON */ }
    return { status: response.status, body: parsed };
  }

  async function ok(name: Name, method: string, path: string, body?: unknown): Promise<Json> {
    const result = await request(name, method, path, body);
    if (result.status < 200 || result.status >= 300) {
      throw new Error(`${method} ${path} (${name}): ${result.status} ${JSON.stringify(result.body)}`);
    }
    return result.body;
  }

  const org = (name: Name, method: string, path = "", body?: unknown) =>
    ok(name, method, `/church-organization${path}`, body);

  async function configure(change: (config: OrganizationConfig) => void) {
    const current = await org("admin", "GET");
    change(current.config);
    return org("admin", "PUT", "", { config: current.config, revision: current.revision });
  }

  beforeAll(async () => {
    prisma = new PrismaClient();
    await prisma.$connect();
    const organization = await prisma.organization.create({ data: { name: "Teste organização", slug: `org-test-${suffix}` } });
    const church = await prisma.church.create({ data: { organizationId: organization.id, name: "Congregação teste", slug: `church-${suffix}` } });
    scope = { organizationId: organization.id, churchId: church.id };
    const other = await prisma.organization.create({ data: { name: "Outra organização", slug: `other-${suffix}` } });
    const otherChurch = await prisma.church.create({ data: { organizationId: other.id, name: "Outra congregação", slug: `other-${suffix}` } });
    foreign = { organizationId: other.id, churchId: otherChurch.id };

    const roles: Record<string, string> = {};
    for (const code of ["PLATFORM_ADMIN", "PASTOR", "LIDER_MINISTERIO", "MEMBRO", "SECRETARIA"]) {
      roles[code] = (await prisma.role.upsert({ where: { code }, create: { code, name: code }, update: {} })).id;
    }
    const names: Name[] = ["admin", "pastor", "leader", "ana", "bruno", "carla", "member", "outsider"];
    for (const name of names) {
      const own = name === "outsider" ? foreign : scope;
      const person = await prisma.person.create({
        data: { organizationId: own.organizationId, homeChurchId: own.churchId, displayName: `Pessoa ${name}`, status: "ACTIVE", kind: "MEMBER" },
      });
      const email = `${name}-${suffix}@example.test`;
      const user = await prisma.user.create({ data: { personId: person.id, email, status: "ACTIVE" } });
      people[name] = { personId: person.id, userId: user.id, email };
      const role = name === "admin" ? "PLATFORM_ADMIN" : name === "pastor" ? "PASTOR" : "MEMBRO";
      await prisma.grant.create({ data: { ...own, userId: user.id, roleId: roles[role] } });
    }
    arts = (await prisma.ministry.create({
      data: { ...scope, name: "Artes", slug: "artes", leaderPersonId: people.leader.personId, publishStatus: "PUBLISHED" },
    })).id;
    legacy = (await prisma.ministry.create({ data: { ...scope, name: "Equipe Conexão", slug: "conexao" } })).id;
    const track = await prisma.discipleshipTrack.create({
      data: {
        ...scope, code: "conexao", name: "Acolhimento existente",
        stages: { create: [{ sortOrder: 1, code: "recepcao", title: "Recepção existente" }] },
      },
    });
    trackId = track.id;

    const db = prisma as never;
    const pilot = { getPilotChurch: async () => scope } as never;
    ministries = new MinistriesService(db, pilot);
    rosters = new PersonalRosterService(db, pilot);
    gate = new MinistryMembershipGateService(db, pilot);
    const service = new ChurchOrganizationService(db, pilot, rosters, ministries);
    const module = await Test.createTestingModule({
      controllers: [ChurchOrganizationController, ServiceOrdersController, EventsController, DiscipleshipController],
      providers: [
        { provide: ChurchOrganizationService, useValue: service },
        { provide: ServiceOrdersService, useValue: new ServiceOrdersService(db, pilot) },
        { provide: ServiceOrderPlannerService, useValue: new ServiceOrderPlannerService(db, pilot) },
        { provide: EventsService, useValue: new EventsService(db, pilot) },
        { provide: DiscipleshipService, useValue: new DiscipleshipService(db, pilot) },
        { provide: APP_GUARD, useValue: new RolesGuard(new Reflector()) },
      ],
    }).useMocker(() => ({})).compile();
    app = module.createNestApplication({ logger: false });
    app.use(async (req: Json, _res: unknown, next: (error?: unknown) => void) => {
      try {
        const name = req.headers["x-test-user"] as Name | undefined;
        if (name && people[name]) req.user = await actor(name);
        next();
      } catch (error) { next(error); }
    });
    await app.listen(0, "127.0.0.1");
    base = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    if (app) await app.close();
    if (!prisma) return;
    try {
      if (scope) await cleanup();
    } finally {
      await prisma.$disconnect();
    }
  });

  /** Remove somente os dados das organizações criadas por este teste. */
  async function cleanup() {
    const organizations = [scope.organizationId, foreign?.organizationId].filter(Boolean) as string[];
    await prisma.$transaction(async tx => {
      await tx.$executeRawUnsafe("SET LOCAL session_replication_role = replica");
      const columns = await tx.$queryRaw<Array<{ table_name: string; column_name: string }>>`
        SELECT column_info.table_name, column_info.column_name
        FROM information_schema.columns column_info
        JOIN information_schema.tables tables_info
          ON tables_info.table_schema = column_info.table_schema AND tables_info.table_name = column_info.table_name
        WHERE column_info.table_schema = 'public' AND tables_info.table_type = 'BASE TABLE'`;
      const tables = new Map<string, Set<string>>();
      for (const column of columns) {
        if (!tables.has(column.table_name)) tables.set(column.table_name, new Set());
        tables.get(column.table_name)!.add(column.column_name);
      }
      const foreignKeys = await tx.$queryRaw<Array<{
        child: string; parent: string; child_columns: string[]; parent_columns: string[];
      }>>`
        SELECT child.relname AS child, parent.relname AS parent,
          ARRAY(SELECT a.attname::text FROM unnest(c.conkey) WITH ORDINALITY k(n, i)
            JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.n ORDER BY k.i) AS child_columns,
          ARRAY(SELECT a.attname::text FROM unnest(c.confkey) WITH ORDINALITY k(n, i)
            JOIN pg_attribute a ON a.attrelid = c.confrelid AND a.attnum = k.n ORDER BY k.i) AS parent_columns
        FROM pg_constraint c
        JOIN pg_class child ON child.oid = c.conrelid
        JOIN pg_class parent ON parent.oid = c.confrelid
        WHERE c.contype = 'f'`;
      const quote = (value: string) => `"${value.replace(/"/g, '""')}"`;
      const selected = new Map<string, Set<string>>();
      const add = (table: string, rows: Array<{ row: string }>) => {
        const set = selected.get(table) ?? new Set<string>();
        let changed = false;
        for (const { row } of rows) if (!set.has(row)) { set.add(row); changed = true; }
        selected.set(table, set);
        return changed;
      };
      for (const [table, fields] of tables) {
        if (fields.has("organization_id")) {
          add(table, await tx.$queryRawUnsafe(
            `SELECT ctid::text AS row FROM ${quote(table)} WHERE organization_id = ANY($1::text[])`, organizations,
          ));
        }
      }
      add("organizations", await tx.$queryRawUnsafe(
        "SELECT ctid::text AS row FROM organizations WHERE id = ANY($1::text[])", organizations,
      ));
      let changed = true;
      while (changed) {
        changed = false;
        for (const fk of foreignKeys) {
          const parentRows = selected.get(fk.parent);
          if (!parentRows?.size || fk.child === "roles") continue;
          const condition = fk.child_columns.map((column, index) =>
            `child.${quote(column)} = parent.${quote(fk.parent_columns[index])}`).join(" AND ");
          const rows = await tx.$queryRawUnsafe<Array<{ row: string }>>(
            `SELECT child.ctid::text AS row FROM ${quote(fk.child)} child
             JOIN ${quote(fk.parent)} parent ON ${condition}
             WHERE parent.ctid = ANY($1::text[]::tid[])`, [...parentRows],
          );
          if (add(fk.child, rows)) changed = true;
        }
      }
      for (const [table, rows] of selected) {
        if (rows.size) await tx.$executeRawUnsafe(
          `DELETE FROM ${quote(table)} WHERE ctid = ANY($1::text[]::tid[])`, [...rows],
        );
      }
    }, { timeout: 60000 });
  }

  it("restringe a administração e preserva os valores anteriores na primeira leitura", async () => {
    expect((await request(null, "GET", "/church-organization")).status).toBe(401);
    expect((await request("member", "GET", "/church-organization")).status).toBe(403);
    expect((await request("pastor", "PUT", "/church-organization", { config: {}, revision: null })).status).toBe(403);
    expect((await request("outsider", "GET", "/church-organization/me")).status).toBe(403);
    const initial = await org("admin", "GET");
    expect(initial.revision).toBeNull();
    expect(initial.config.functions.connection.trackName).toBe("Acolhimento existente");
    expect(initial.config.functions.connection.stages[0].title).toBe("Recepção existente");
    expect(initial.ministries.find((item: Json) => item.id === legacy).classification)
      .toMatchObject({ kind: "SYSTEM_FUNCTION", systemFunction: "connection" });
  });

  it("cria Louvor e Artes com módulos separados sem duplicar nem criar ministérios de funções", async () => {
    expect((await request("admin", "POST", "/church-organization/initialize", { modules: [{ name: "", parent: "artes" }] })).status).toBe(400);
    const modules = [
      { name: "Teatro", parent: "artes" }, { name: "Dança", parent: "artes" },
      { name: "Mídia", parent: "artes" }, { name: "Orquestra", parent: "louvor" },
    ];
    expect(await org("admin", "POST", "/initialize", { modules })).toEqual({ createdMinistries: 1, createdModules: 4 });
    expect(await org("admin", "POST", "/initialize", { modules })).toEqual({ createdMinistries: 0, createdModules: 0 });
    const overview = await org("admin", "GET");
    const artsData = overview.ministries.find((item: Json) => item.slug === "artes");
    const louvorData = overview.ministries.find((item: Json) => item.slug === "louvor");
    louvor = louvorData.id;
    theater = artsData.modules.find((item: Json) => item.name === "Teatro").id;
    dance = artsData.modules.find((item: Json) => item.name === "Dança").id;
    orchestra = louvorData.modules.find((item: Json) => item.name === "Orquestra").id;
    expect(artsData.classification.pattern).toBe("ARTES");
    expect(louvorData.classification.pattern).toBe("LOUVOR");
    expect(overview.config.functions.connection.trackName).toBe("Acolhimento existente");

    const admin = await actor("admin");
    for (const [name, slug] of [["Ordem do Culto", "ordem-do-culto"], ["Eventos e Logística", "eventos-logistica"], ["Equipe Conexão", "equipe-conexao"]]) {
      await expect(ministries.createMinistry(admin, { name, slug })).rejects.toThrow();
    }
    const listed = JSON.stringify(await ministries.listMinistries(admin));
    expect(listed).toContain(arts);
    expect(listed).not.toContain(legacy);
    expect((await request("admin", "POST", "/church-organization/modules", { ministryId: legacy, name: "Outro" })).status).toBe(400);
    await org("admin", "POST", "/modules", { ministryId: arts, name: "Fotografia" });
  });

  it("dá a cada líder acesso somente ao próprio módulo", async () => {
    await org("leader", "PUT", `/modules/${theater}/leaders`, { personIds: [people.ana.personId], expectedPersonIds: [] });
    await org("admin", "PUT", `/modules/${dance}/leaders`, { personIds: [people.bruno.personId] });
    await org("admin", "PUT", `/modules/${orchestra}/leaders`, { personIds: [people.carla.personId] });
    expect((await request("admin", "PUT", `/church-organization/modules/${theater}/leaders`, {
      personIds: [people.member.personId], expectedPersonIds: [],
    })).status).toBe(409);
    expect((await request("ana", "PUT", `/church-organization/modules/${theater}/leaders`, {
      personIds: [people.member.personId],
    })).status).toBe(403);
    expect((await request("admin", "PUT", `/church-organization/modules/${theater}/leaders`, {
      personIds: [people.outsider.personId],
    })).status).toBe(400);

    await org("ana", "POST", `/modules/${theater}/members`, { personId: people.member.personId, action: "add" });
    await org("bruno", "POST", `/modules/${dance}/members`, { personId: people.carla.personId, action: "add" });

    const mine = await org("ana", "GET", "/me");
    expect(mine.modules.map((item: Json) => item.id)).toEqual([theater]);
    const detail = await org("ana", "GET", `/modules/${theater}?month=${month}`);
    expect(detail.members.map((item: Json) => item.id).sort()).toEqual([people.ana.personId, people.member.personId].sort());
    expect(detail.permissions).toMatchObject({ wholeMinistry: false, manageLeaders: false, prepareRoster: true, publishRoster: false });

    for (const [method, path, body] of [
      ["GET", `/modules/${dance}`, undefined],
      ["POST", `/modules/${dance}/members`, { personId: people.ana.personId, action: "add" }],
      ["POST", `/modules/${dance}/roster/preview`, { month }],
      ["POST", `/modules/${dance}/roster/save`, { month, fingerprint: "x" }],
      ["PUT", `/modules/${dance}`, { expectedUpdatedAt: detail.updatedAt, rules: detail.rules }],
    ] as const) {
      expect((await request("ana", method, `/church-organization${path}`, body)).status).toBe(403);
    }
    const ana = await actor("ana");
    await expect(rosters.monthlySimulation(ana, arts, { month, moduleId: dance })).rejects.toThrow();
    const whole = await rosters.monthlySimulation(ana, arts, { month });
    expect(JSON.stringify(whole)).not.toContain(dance);
    const memberships = await gate.readMemberships(ana, arts);
    expect(JSON.stringify(memberships)).not.toContain(people.bruno.personId);

    expect((await org("leader", "GET", "/me")).modules.length).toBe(4);
    expect((await org("ana", "GET", "/people?q=Pessoa")).people.length).toBeGreaterThan(0);
    expect(await org("ana", "GET", "/people?q=a")).toEqual({ people: [] });
    expect((await request("member", "GET", "/church-organization/people?q=Pessoa")).status).toBe(403);
  });

  it("salva, prepara e publica escalas conforme as regras definidas pela administração", async () => {
    await configure(config => {
      config.patterns.ARTES.cultTypes = ["sunday_evening"];
      config.patterns.ARTES.minIntervalDays = 0;
      config.patterns.ARTES.maxMonthlyAssignments = 2;
      config.patterns.ARTES.overrideModuleLimits = true;
      config.patterns.ARTES.survey = "NEVER";
      config.patterns.LOUVOR.cultTypes = ["thursday_evening"];
      config.patterns.LOUVOR.survey = "NEVER";
      config.calendar.sunday_evening = "18:30";
      config.calendar.thursday_evening = "19:45";
    });
    const detail = await org("ana", "GET", `/modules/${theater}?month=${month}`);
    expect(detail.rules).toMatchObject({ minIntervalDays: 0, maxMonthlyAssignments: 2 });
    expect((await request("ana", "PUT", `/church-organization/modules/${theater}`, {
      expectedUpdatedAt: detail.updatedAt, rules: { ...detail.rules, maxMonthlyAssignments: 8 },
    })).status).toBe(403);
    await org("ana", "PUT", `/modules/${theater}`, { expectedUpdatedAt: detail.updatedAt, rules: detail.rules });
    expect((await request("ana", "PUT", `/church-organization/modules/${theater}`, {
      expectedUpdatedAt: detail.updatedAt, rules: detail.rules,
    })).status).toBe(409);

    const preview = await org("ana", "POST", `/modules/${theater}/roster/preview`, { month });
    expect(preview.rosters.length).toBeGreaterThan(0);
    for (const roster of preview.rosters) {
      const date = new Date(roster.serviceAt);
      expect(date.toISOString().slice(11, 16)).toBe("21:30");
      for (const position of roster.positions) {
        if (position.personId) expect([people.ana.personId, people.member.personId]).toContain(position.personId);
      }
    }
    const counts = new Map<string, number>();
    for (const position of preview.rosters.flatMap((roster: Json) => roster.positions)) {
      if (position.personId) counts.set(position.personId, (counts.get(position.personId) ?? 0) + 1);
    }
    expect(counts.size).toBeGreaterThan(0);
    for (const count of counts.values()) expect(count).toBeLessThanOrEqual(2);

    await org("ana", "POST", `/modules/${theater}/roster/save`, { month, fingerprint: preview.revision });
    const saved = await org("ana", "GET", `/modules/${theater}?month=${month}`);
    expect(saved.rosters.length).toBe(preview.rosters.length);
    expect(await prisma.roster.count({ where: { ...scope, moduleId: { not: theater } } })).toBe(0);
    const rosterId = saved.rosters[0].id;
    expect((await request("ana", "POST", `/church-organization/modules/${theater}/roster/${rosterId}/publish`, {})).status).toBe(403);

    await configure(config => { config.patterns.ARTES.moduleLeadersPublish = true; });
    expect((await request("bruno", "POST", `/church-organization/modules/${dance}/roster/${rosterId}/publish`, {})).status).toBe(404);
    await org("ana", "POST", `/modules/${theater}/roster/${rosterId}/publish`, {});
    expect((await prisma.roster.findUniqueOrThrow({ where: { id: rosterId } })).status).toBe("PUBLISHED");

    const music = await org("carla", "POST", `/modules/${orchestra}/roster/preview`, { month });
    expect(music.rosters.length).toBeGreaterThan(0);
    expect(music.rosters[0].serviceAt.slice(11, 16)).toBe("22:45");
    expect(music.rosters.flatMap((roster: Json) => roster.positions).every((position: Json) => !position.personId)).toBe(true);

    const orchestraDetail = await org("admin", "GET", `/modules/${orchestra}?month=${month}`);
    await org("admin", "PUT", `/modules/${orchestra}`, {
      expectedUpdatedAt: orchestraDetail.updatedAt,
      rules: { ...orchestraDetail.rules, qualifications: { orquestra: [people.carla.personId] } },
      override: { pattern: "LOUVOR", manual: false },
    });
    const qualified = await org("carla", "POST", `/modules/${orchestra}/roster/preview`, { month });
    expect(qualified.rosters.flatMap((roster: Json) => roster.positions).some((position: Json) =>
      position.personId === people.carla.personId)).toBe(true);

    await configure(config => {
      config.patterns.ARTES.moduleLeadersPrepare = false;
      config.patterns.ARTES.moduleLeadersManageTeam = false;
    });
    expect((await request("ana", "POST", `/church-organization/modules/${theater}/roster/preview`, { month })).status).toBe(403);
    expect((await request("ana", "POST", `/church-organization/modules/${theater}/members`, {
      personId: people.member.personId, action: "remove",
    })).status).toBe(403);
    await configure(config => {
      config.patterns.ARTES.moduleLeadersPrepare = true;
      config.patterns.ARTES.moduleLeadersManageTeam = true;
    });
  });

  it("mantém a Ordem do Culto com o pastor e permite delegar e revogar a ajuda", async () => {
    const body = {
      title: "Culto de teste", serviceAt: "2028-03-05T19:00:00-03:00",
      items: [{ title: "Abertura", minutes: 10 }],
    };
    expect((await request("ana", "POST", "/service-orders", body)).status).toBe(403);
    const initial = await org("pastor", "GET", "/service-order/delegation");
    await org("pastor", "PUT", "/service-order/delegation", { personIds: [people.ana.personId], revision: initial.revision });
    expect((await request("ana", "GET", "/church-organization/service-order/delegation")).status).toBe(403);

    const created = await ok("ana", "POST", "/service-orders", body);
    const id = created.id ?? created.order?.id;
    expect(id).toBeTruthy();
    await ok("ana", "GET", "/service-orders");
    expect((await request("ana", "POST", `/service-orders/${id}/approve`, {})).status).toBe(403);
    await ok("pastor", "POST", `/service-orders/${id}/approve`, {});
    expect((await request("ana", "POST", `/service-orders/${id}/publish`, {})).status).toBe(403);

    await configure(config => {
      config.functions.service_order.delegatesCanPublish = true;
      config.functions.service_order.maxItems = 1;
      config.functions.service_order.maxItemMinutes = 20;
    });
    await ok("ana", "POST", `/service-orders/${id}/publish`, {});
    expect((await request("ana", "POST", "/service-orders", {
      ...body, serviceAt: "2028-03-06T19:00:00-03:00", items: [{ title: "Longo", minutes: 21 }],
    })).status).toBe(400);
    expect((await org("ana", "GET", "/me")).serviceOrderLimits).toEqual({ maxItems: 1, maxItemMinutes: 20 });

    const current = await org("pastor", "GET", "/service-order/delegation");
    await org("pastor", "PUT", "/service-order/delegation", { personIds: [], revision: current.revision });
    expect((await request("ana", "GET", "/service-orders")).status).toBe(403);
    await configure(config => { config.functions.service_order.pastorCanDelegate = false; });
    expect((await request("pastor", "GET", "/church-organization/service-order/delegation")).status).toBe(403);
    expect(await prisma.ministry.count({ where: { ...scope, slug: { in: ["oc", "ordem-do-culto"] } } })).toBe(0);
    expect(louvor).toBeTruthy();
  });

  it("libera Eventos e Conexão como funções e aplica as regras salvas", async () => {
    const event = { name: "Encontro", slug: `encontro-${suffix}`, startsAt: "2028-03-10T19:00:00-03:00" };
    expect((await request("member", "POST", "/events", event)).status).toBe(403);
    await configure(config => {
      config.functions.events.personIds = [people.member.personId];
      config.functions.events.defaultTicketPolicy = "PARTICIPANT";
      config.functions.events.requireLocation = true;
      config.functions.connection.personIds = [people.bruno.personId];
      config.functions.connection.trackName = "Acolhimento configurado";
      config.functions.connection.stages[0].title = "Boas-vindas";
    });
    await ok("member", "POST", "/events", event);
    const stored = await prisma.portalEvent.findFirstOrThrow({ where: { ...scope, slug: event.slug } });
    expect(stored.ticketPolicy).toBe("PARTICIPANT");
    await expect(new EventsService(prisma as never, { getPilotChurch: async () => scope } as never)
      .patch(await actor("member"), stored.id, { status: "PUBLISHED" })).rejects.toThrow("local");

    await ok("bruno", "GET", "/discipleship/tracks");
    expect((await request("member", "GET", "/discipleship/tracks")).status).toBe(403);
    const track = await prisma.discipleshipTrack.findUniqueOrThrow({ where: { id: trackId }, include: { stages: true } });
    expect(track.name).toBe("Acolhimento configurado");
    expect(track.stages[0].title).toBe("Boas-vindas");

    await configure(config => {
      config.functions.events.enabled = false;
      config.functions.connection.personIds = [];
    });
    expect((await request("member", "GET", "/events")).status).toBe(403);
    expect((await request("bruno", "GET", "/discipleship/tracks")).status).toBe(403);
  });

  it("rejeita alterações concorrentes e referências de outra congregação", async () => {
    const current = await org("admin", "GET");
    const foreignMinistry = await prisma.ministry.create({ data: { ...foreign, name: "Externo", slug: "externo" } });
    const invalid = structuredClone(current.config);
    invalid.ministries[foreignMinistry.id] = { kind: "MINISTRY", pattern: "GERAL", systemFunction: null };
    expect((await request("admin", "PUT", "/church-organization", { config: invalid, revision: current.revision })).status).toBe(400);
    invalid.ministries = {};
    invalid.functions.events.personIds = [people.outsider.personId];
    expect((await request("admin", "PUT", "/church-organization", { config: invalid, revision: current.revision })).status).toBe(400);

    await org("admin", "PUT", "", { config: current.config, revision: current.revision });
    expect((await request("admin", "PUT", "/church-organization", { config: current.config, revision: current.revision })).status).toBe(409);
    expect(await prisma.systemSettingRevision.count({
      where: { ...scope, catalogKey: "organization.structure", lifecycle: "PUBLISHED" },
    })).toBe(1);
  });

  it("remove integrantes e revoga o acesso do líder sem apagar os demais vínculos", async () => {
    expect((await request("ana", "POST", `/church-organization/modules/${theater}/members`, {
      personId: people.ana.personId, action: "remove",
    })).status).toBe(409);
    await org("ana", "POST", `/modules/${theater}/members`, { personId: people.member.personId, action: "remove" });
    expect((await org("ana", "GET", `/modules/${theater}?month=${month}`)).members.map((item: Json) => item.id))
      .toEqual([people.ana.personId]);
    await org("admin", "PUT", `/modules/${theater}/leaders`, { personIds: [], expectedPersonIds: [people.ana.personId] });
    expect((await request("ana", "GET", `/church-organization/modules/${theater}`)).status).toBe(403);
    expect((await org("ana", "GET", "/me")).modules).toEqual([]);
    expect(await prisma.grant.count({ where: { userId: people.ana.userId, role: { code: "LIDER_MINISTERIO" } } })).toBe(0);
    expect((await org("bruno", "GET", `/modules/${dance}`)).id).toBe(dance);
  });
  it("mantém o isolamento quando o ministério ainda não tem líder titular", async () => {
    await prisma.ministry.update({ where: { id: arts }, data: { leaderPersonId: null } });
    try {
      expect((await org("bruno", "GET", "/me")).modules.map((item: Json) => item.id)).toEqual([dance]);
      expect((await request("bruno", "GET", `/church-organization/modules/${theater}`)).status).toBe(403);
      const bruno = await actor("bruno");
      await expect(ministries.patchMinistry(bruno, arts, { description: "Alteração indevida" })).rejects.toThrow();
      await expect(ministries.saveRosterModule(bruno, arts, "Módulo indevido")).rejects.toThrow();
    } finally {
      await prisma.ministry.update({ where: { id: arts }, data: { leaderPersonId: people.leader.personId } });
    }
  });

  it("preserva as escalas existentes quando a administração altera o horário do culto", async () => {
    const before = await prisma.roster.findMany({ where: { ...scope, moduleId: theater }, orderBy: { serviceAt: "asc" } });
    await configure(config => { config.calendar.sunday_evening = "20:15"; });
    const preview = await org("leader", "POST", `/modules/${theater}/roster/preview`, { month });
    expect(preview.rosters.map((roster: Json) => roster.serviceAt)).toEqual(before.map(roster => roster.serviceAt.toISOString()));
    await org("leader", "POST", `/modules/${theater}/roster/save`, { month, fingerprint: preview.revision });
    expect(await prisma.roster.count({ where: { ...scope, moduleId: theater } })).toBe(before.length);
    const next = await org("leader", "POST", `/modules/${theater}/roster/preview`, { month: "2028-04" });
    expect(next.rosters[0].serviceAt.slice(11, 16)).toBe("23:15");
  });

  it("trata o cadastro anterior de Mídia como módulo de Artes e preserva o registro", async () => {
    const previous = await prisma.ministry.create({
      data: { ...scope, name: "Mídia", slug: `midia-${suffix}`, leaderPersonId: people.member.personId, publishStatus: "PUBLISHED", visibility: "PUBLIC" },
    });
    const media = (await prisma.ministryRosterModule.findFirstOrThrow({ where: { ministryId: arts, name: "Mídia" } })).id;
    const listed = await ministries.listMinistries(await actor("admin"));
    expect(listed.ministries.map(item => item.id)).toContain(arts);
    expect(listed.ministries.map(item => item.id)).not.toContain(previous.id);
    expect(await prisma.ministry.findUnique({ where: { id: previous.id } })).toMatchObject({ name: "Mídia", leaderPersonId: people.member.personId });

    const overview = await org("admin", "GET");
    expect(overview.ministries.find((item: Json) => item.id === previous.id).representedBy).toMatchObject({
      moduleId: media, ministryId: arts, ministryName: "Artes",
    });
    expect((await org("member", "GET", "/me")).modules.map((item: Json) => item.id)).toEqual([media]);
    expect((await org("member", "GET", `/modules/${media}`)).permissions).toMatchObject({ wholeMinistry: false });
    expect((await request("member", "GET", `/church-organization/modules/${theater}`)).status).toBe(403);
    await expect(ministries.getMinistry(await actor("member"), previous.id)).rejects.toThrow();

    await configure(config => {
      config.ministries[previous.id] = { kind: "MINISTRY", pattern: "GERAL", systemFunction: null, keepIndependent: true };
    });
    expect((await ministries.listMinistries(await actor("admin"))).ministries.map(item => item.id)).toContain(previous.id);
    await configure(config => {
      config.ministries[previous.id] = { kind: "MINISTRY", pattern: "GERAL", systemFunction: null };
    });
    expect((await ministries.listMinistries(await actor("admin"))).ministries.map(item => item.id)).not.toContain(previous.id);
  });

});
