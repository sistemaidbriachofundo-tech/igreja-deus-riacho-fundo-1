import { NotificationsService } from "./notifications.service";

describe("NotificationsService", () => {
  const scope = { churchId: "riacho", organizationId: "church-org" };
  const volunteer = { userId: "user-me", personId: "me", email: "user@example.test", ...scope, grants: [{ roleCode: "MEMBRO", ...scope }] };

  function fixture() {
    const roster = { list: jest.fn().mockResolvedValue({ notices: [{
      id: "published:assignment:me", kind: "published", title: "Nova escala", body: "Consulte a escala",
      path: "/app/servir/meu-espaco/", createdAt: new Date(),
    }] }) };
    const groups = { inbox: jest.fn().mockResolvedValue([]) };
    const readAt = new Date();
    const seen = { findMany: jest.fn().mockResolvedValue([{ noticeId: "published:assignment:me", readAt }]),
      createMany: jest.fn().mockResolvedValue({ count: 1 }) };
    const ministries = { findMany: jest.fn().mockResolvedValue([{ id: "atmosfera", leaderPersonId: "defined-leader" }, { id: "other" }]) };
    const assignments = { findMany: jest.fn().mockResolvedValue([{
      id: "declined", declinedAt: new Date(), slot: { id: "entry", roleLabel: "Entrada",
        roster: { id: "r1", ministryId: "atmosfera", title: "Culto 10h", serviceAt: new Date(Date.now() + 3600000), status: "PUBLISHED", module: { name: "Recepção" } },
        assignments: [{ status: "CONFIRMED" }],
      },
    }]) };
    const ledger = { findMany: jest.fn().mockResolvedValue([]) };
    const birthdayNotice = { findMany: jest.fn().mockResolvedValue([]) };
    const admissionProtocol = { findMany: jest.fn().mockResolvedValue([]) };
    const auditLog = { findMany: jest.fn().mockResolvedValue([]) };
    const db = { workspaceNotificationRead: seen, ministry: ministries, rosterAssignment: assignments, ledgerEntry: ledger, admissionProtocol, auditLog, birthdayNotice };
    return { service: new NotificationsService(db as never, { getPilotChurch: async () => scope } as never, roster as never, groups as never),
      seen, roster, ministries, ledger, assignments, admissionProtocol, readAt, birthdayNotice };
  }

  it("opens the volunteer's exact assignment and uses account-scoped read receipts", async () => {
    const { service, seen, ledger, ministries, readAt } = fixture();
    const result = await service.list(volunteer);
    expect(result).toMatchObject({ unread: 0, items: [{ href: "/app/servir/meu-espaco/#escala-assignment", readAt }] });
    expect(seen.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: {
      userId: volunteer.userId, churchId: scope.churchId, noticeId: { in: ["published:assignment:me"] },
    } }));
    expect(ledger.findMany).not.toHaveBeenCalled();
    expect(ministries.findMany).not.toHaveBeenCalled();
  });

  it("rejects read receipts for unrelated notices and suppresses duplicate receipts", async () => {
    const { service, seen } = fixture();
    expect(await service.markRead(volunteer, ["published:assignment:me", "decline:another-church", "published:assignment:me"])).toEqual({ marked: 1 });
    expect(seen.createMany).toHaveBeenCalledWith({ skipDuplicates: true, data: [{
      userId: volunteer.userId, churchId: scope.churchId, noticeId: "published:assignment:me",
    }] });
  });

  it("inclui oração, aniversário, repertório e aviso do aplicativo", async () => {
    const { service } = fixture();
    const now = new Date("2026-12-09T15:00:00.000Z");
    const db = (service as unknown as { db: Record<string, { findMany: jest.Mock }> }).db;
    db.prayerBell = { findMany: jest.fn().mockResolvedValue([{ id: "bell", createdAt: now }]) };
    db.birthdayNotice.findMany.mockResolvedValue([{ id: "b1", createdAt: now }]);
    db.worshipRepertoire = { findMany: jest.fn().mockResolvedValue([{
      id: "rep", rosterId: "ros", serviceAt: now, scheduledAt: now, createdAt: now,
    }]) };
    db.rosterAssignment.findMany.mockImplementation(async (args: { where?: { declinedAt?: unknown } }) => {
      if (args.where?.declinedAt) return [];
      return [{ id: "asg", slot: { rosterId: "ros" } }];
    });
    db.appNotice = { findMany: jest.fn().mockResolvedValue([
      { id: "app", kind: "birthday", title: "Hoje", body: "Na equipe", path: "/app/servir/", createdAt: now },
      { id: "app2", kind: "desconhecido", title: "Aviso", body: "Texto", path: "/app/", createdAt: now },
    ]) };
    const pastor = { ...volunteer, grants: [{ ...scope, roleCode: "PASTOR" }] };
    const pastoral = await service.list(pastor, now);
    expect(pastoral.items.map(item => item.id)).toEqual(expect.arrayContaining(["prayer:bell", "birthday:b1", "worship:rep", "app:app"]));
    const secretary = { ...volunteer, grants: [{ ...scope, roleCode: "SECRETARIA" }] };
    const desk = await service.list(secretary, now);
    expect(desk.items.find(item => item.id === "birthday:b1")?.href).toContain("secretaria");
    const member = await service.list(volunteer, now);
    expect(member.items.find(item => item.id === "birthday:b1")?.href).toBe("/app/servir/aniversariantes/");
  });

  it("does not open the feed across congregations", async () => {
    const { service, roster } = fixture();
    expect(await service.list({ ...volunteer, churchId: "another" })).toEqual({ items: [], unread: 0 });
    expect(roster.list).not.toHaveBeenCalled();
  });

  it("shows a filled vacancy to the assigned leader with the original notice ID", async () => {
    const { service, assignments } = fixture();
    const leader = { ...volunteer, grants: [{ ...scope, roleCode: "LIDER_MINISTERIO", ministryId: "atmosfera" }] };
    const result = await service.list(leader);
    expect(result.items).toEqual(expect.arrayContaining([expect.objectContaining({
      id: "decline:declined", state: "Vaga preenchida", href: "/app/ministerios/?ministry=atmosfera&aba=escalas&escala=r1#posto-entry",
    })]));
    expect(assignments.findMany.mock.calls[0][0].where.slot.roster.ministryId.in).toEqual(["atmosfera"]);
  });

  it("links pastoral decisions to their own queues", async () => {
    const { service, ministries, ledger, admissionProtocol } = fixture();
    const pastor = { ...volunteer, grants: [{ ...scope, roleCode: "PASTOR" }] };
    const now = new Date();
    ministries.findMany.mockResolvedValue([]);
    ledger.findMany.mockResolvedValue([{
      id: "expense-1", description: "Material", amountCents: 1500, status: "PENDING_APPROVAL",
      createdByUserId: "treasurer", firstApprovedAt: now, rejectedAt: null, secondApprovedAt: null,
    }]);
    admissionProtocol.findMany.mockResolvedValueOnce([{
      id: "admission-1", status: "AWAITING_PASTOR", updatedAt: now, person: { displayName: "Pessoa de teste" },
    }]);
    const result = await service.priorities(pastor, now);
    expect(result.pending).toEqual(expect.arrayContaining([
      expect.objectContaining({ href: "/app/pastoral/despesas/?despesa=expense-1" }),
      expect.objectContaining({ href: "/app/pastoral/admissoes/?protocolo=admission-1" }),
    ]));
  });

  it("entrega o aniversário só ao destinatário e abre a página do papel", async () => {
    const { service, birthdayNotice, seen } = fixture();
    const now = new Date("2026-12-02T15:00:00.000Z");
    birthdayNotice.findMany.mockImplementation(async ({ where }: { where: { recipientPersonId?: string } }) =>
      where.recipientPersonId === "me" ? [{ id: "n1", createdAt: now }] : []);
    const pastor = { ...volunteer, grants: [{ ...scope, roleCode: "PASTOR" }] };
    const secretary = { ...volunteer, grants: [{ ...scope, roleCode: "SECRETARIA" }] };
    const leader = { ...volunteer, grants: [{ ...scope, roleCode: "LIDER_MINISTERIO", ministryId: "atmosfera" }] };

    const pastoral = await service.list(pastor, now);
    expect(pastoral.items).toEqual(expect.arrayContaining([expect.objectContaining({
      id: "birthday:n1", category: "Aniversariantes", href: "/app/pastoral/aniversariantes/", readAt: null,
    })]));
    expect(pastoral.unread).toBe(pastoral.items.filter(item => !item.readAt).length);
    expect(birthdayNotice.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        churchId: scope.churchId, recipientPersonId: "me", occasionDate: new Date("2026-12-02T12:00:00.000Z"),
      }),
    }));

    expect((await service.list(secretary, now)).items).toEqual(expect.arrayContaining([
      expect.objectContaining({ href: "/app/secretaria/aniversariantes/", detail: "Na congregação" }),
    ]));
    expect((await service.list(leader, now)).items).toEqual(expect.arrayContaining([
      expect.objectContaining({ href: "/app/servir/aniversariantes/", detail: "Na sua equipe, grupo ou acompanhamento" }),
    ]));

    const other = await service.list({ ...volunteer, personId: "outra", userId: "user-outra" }, now);
    expect(other.items.some(item => item.category === "Aniversariantes")).toBe(false);
    const missingPerson = await service.list({ ...volunteer, personId: "" }, now);
    expect(missingPerson.items.some(item => item.category === "Aniversariantes")).toBe(false);

    expect(await service.markRead(pastor, ["birthday:n1", "birthday:de-outra-pessoa"])).toEqual({ marked: 1 });
    expect(seen.createMany).toHaveBeenCalledWith({ skipDuplicates: true, data: [{
      userId: pastor.userId, churchId: scope.churchId, noticeId: "birthday:n1",
    }] });
  });

  it("mostra o aviso do aplicativo só para a pessoa da congregação e guarda o link", async () => {
    const createdAt = new Date("2026-12-03T12:00:00.000Z");
    const appNotice = { findMany: jest.fn().mockResolvedValue([{
      id: "event:riacho:inscricao:me", kind: "event", title: "Inscrição confirmada",
      body: "Sua inscrição foi confirmada. O e-mail com o QR continua quando ele já estava previsto.",
      path: "/app/eventos/", createdAt,
    }]) };
    const scoped = new NotificationsService(
      { appNotice, workspaceNotificationRead: { findMany: jest.fn().mockResolvedValue([]), createMany: jest.fn() },
        ministry: { findMany: jest.fn().mockResolvedValue([]) }, rosterAssignment: { findMany: jest.fn().mockResolvedValue([]) },
        ledgerEntry: { findMany: jest.fn().mockResolvedValue([]) }, admissionProtocol: { findMany: jest.fn().mockResolvedValue([]) },
        auditLog: { findMany: jest.fn().mockResolvedValue([]) }, birthdayNotice: { findMany: jest.fn().mockResolvedValue([]) },
      } as never,
      { getPilotChurch: async () => scope } as never,
      { list: jest.fn().mockResolvedValue({ notices: [] }) } as never,
      { inbox: jest.fn().mockResolvedValue([]) } as never,
    );
    const feed = await scoped.list(volunteer, createdAt);
    expect(feed.unread).toBe(1);
    expect(feed.items).toEqual([expect.objectContaining({
      id: "app:event:riacho:inscricao:me", category: "Eventos", href: "/app/eventos/", readAt: null,
    })]);
    expect(feed.items[0]?.detail).not.toMatch(/telefone|\+55/i);
    const other = await scoped.list({ ...volunteer, churchId: "outra" }, createdAt);
    expect(other.items).toEqual([]);
    expect(appNotice.findMany).toHaveBeenCalledTimes(1);
  });
});
