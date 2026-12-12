import { ForbiddenException } from "@nestjs/common";
import type { AuthUser } from "../auth/types/auth-user";
import { EventRegistrationsService } from "../events/event-registrations.service";
import { MinistriesService } from "./ministries.service";

const pilot = {
  organizationId: "org1",
  churchId: "church-rf1",
  organizationSlug: "igreja-de-deus",
  churchSlug: "riacho-fundo-1",
  churchName: "Riacho Fundo I (sintético)",
};

const event = {
  id: "evt-igreja",
  organizationId: pilot.organizationId,
  churchId: pilot.churchId,
  ministryId: null as string | null,
  name: "Conferência sintética",
  startsAt: new Date("2026-12-12T19:00:00.000Z"),
  status: "PUBLISHED",
};

function leader(ministryId: string): AuthUser {
  return {
    userId: `usr-${ministryId}`,
    personId: `per-${ministryId}`,
    email: `${ministryId}@example.test`,
    grants: [{ roleCode: "LIDER_MINISTERIO", organizationId: pilot.organizationId, churchId: pilot.churchId, ministryId }],
  };
}

const gestor: AuthUser = {
  userId: "usr-gestor",
  personId: "per-gestor",
  email: "gestor.eventos@example.test",
  grants: [{ roleCode: "SECRETARIA", organizationId: pilot.organizationId, churchId: pilot.churchId }],
};

describe("escala ministerial de evento", () => {
  function rosterService(store: { rosters: Array<Record<string, unknown>> }) {
    const prisma = {
      portalEvent: { findFirst: async () => event },
      ministry: {
        findFirst: async ({ where }: { where: { id: string } }) =>
          where.id === "min-louvor" || where.id === "min-homens" ? { id: where.id, organizationId: pilot.organizationId, churchId: pilot.churchId, leaderPersonId: `per-${where.id}` } : null,
        findMany: async () => [],
      },
      roster: {
        findFirst: async ({ where }: { where: { ministryId: string } }) =>
          store.rosters.find((roster) => roster.ministryId === where.ministryId) ?? null,
        findMany: async ({ where }: { where: { ministryId?: { in: string[] } | string } }) => {
          const filter = where.ministryId;
          return store.rosters.filter((roster) => {
            if (!filter) return true;
            if (typeof filter === "string") return roster.ministryId === filter;
            return filter.in.includes(String(roster.ministryId));
          });
        },
        create: async ({ data }: { data: Record<string, unknown> }) => {
          const roster = { ...data, id: `rost-${data.ministryId}`, status: "DRAFT", createdAt: new Date(), updatedAt: new Date(), slots: [] };
          store.rosters.push(roster);
          return roster;
        },
      },
      auditLog: { create: async () => ({ id: "audit" }) },
      $transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(prisma),
    };
    return new MinistriesService(prisma as never, { getPilotChurch: async () => pilot } as never);
  }

  it("cria a escala do próprio ministério e não devolve a de outro", async () => {
    const store = { rosters: [] as Array<Record<string, unknown>> };
    const service = rosterService(store);
    const louvor = await service.createEventRoster(leader("min-louvor"), event.id);
    expect(louvor).toMatchObject({ ministryId: "min-louvor", portalEventId: event.id, status: "DRAFT" });
    expect(louvor).not.toHaveProperty("slots");
    expect(store.rosters[0]).toMatchObject({ serviceType: "special_event" });
    const homens = await service.createEventRoster(leader("min-homens"), event.id, "min-homens");
    expect(homens).toMatchObject({ ministryId: "min-homens" });
    store.rosters[0].slots = [{ id: "slot-louvor", roleLabel: "Voz", assignments: [] }];
    const visible = await service.listEventRoster(leader("min-homens"), event.id);
    expect(visible.rosters.map((roster) => roster.ministryId)).toEqual(["min-homens"]);
    await expect(service.listEventRoster(leader("min-homens"), event.id, "min-louvor")).rejects.toBeInstanceOf(ForbiddenException);
    const managed = await service.listEventRoster(gestor, event.id);
    expect(managed.rosters.map((roster) => roster.ministryId).sort()).toEqual(["min-homens", "min-louvor"]);
  });

  it("recusa inscrição e pagamento ao líder e permite ao gestor", async () => {
    const registrations = jest.fn().mockResolvedValue([]);
    const prisma = {
      portalEvent: { findFirst: async () => ({ ...event, ministryId: "min-louvor" }) },
      eventRegistration: { findMany: registrations },
    };
    const service = new EventRegistrationsService(prisma as never, { getPilotChurch: async () => pilot } as never);
    await expect(service.listRegistrations(leader("min-louvor"), event.id)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.confirmManualPayment(leader("min-homens"), "reg-1")).rejects.toBeInstanceOf(ForbiddenException);
    expect(registrations).not.toHaveBeenCalled();
    await expect(service.listRegistrations(gestor, event.id)).resolves.toMatchObject({ eventId: event.id, registrations: [] });
    expect(registrations).toHaveBeenCalledTimes(1);
  });
});
