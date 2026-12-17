import webPush from "web-push";
import { deliverOfficialNotices, endpointAllowed, lockPayload, saveOfficialNotices } from "./official-notice";

describe("canal oficial do aplicativo", () => {
  it("grava uma vez e não repete o mesmo aviso", async () => {
    const rows: Array<{ id: string }> = [];
    const created = await saveOfficialNotices({
      appNotice: {
        createMany: async ({ data, skipDuplicates }) => {
          let count = 0;
          for (const row of data) {
            if (skipDuplicates && rows.some(item => item.id === row.id)) continue;
            rows.push(row);
            count += 1;
          }
          return { count };
        },
        findMany: async () => [],
        updateMany: async () => ({ count: 0 }),
        update: async () => ({}),
      },
    }, [
      notice("birthday:ana"),
      notice("birthday:ana"),
    ]);
    expect(created.created).toBe(1);
    const again = await saveOfficialNotices({
      appNotice: {
        createMany: async ({ data, skipDuplicates }) => {
          let count = 0;
          for (const row of data) {
            if (skipDuplicates && rows.some(item => item.id === row.id)) continue;
            rows.push(row);
            count += 1;
          }
          return { count };
        },
        findMany: async () => [],
        updateMany: async () => ({ count: 0 }),
        update: async () => ({}),
      },
    }, [notice("birthday:ana")]);
    expect(again.created).toBe(0);
    expect(rows).toHaveLength(1);
  });

  it("não chama a rede sem chave e não coloca nome na tela bloqueada", async () => {
    const send = jest.spyOn(webPush, "sendNotification").mockResolvedValue({ statusCode: 201 } as Awaited<ReturnType<typeof webPush.sendNotification>>);
    const quiet = await deliverOfficialNotices(store([]), "riacho", new Date(), {});
    expect(quiet).toEqual({ delivered: 0, attempted: 0, configured: false });
    expect(send).not.toHaveBeenCalled();

    const body = "Feliz aniversário, Ana Exemplo. Telefone +5561999990000.";
    const payload = lockPayload({ id: "birthday:ana", path: "/app/servir/meu-espaco/" });
    expect(`${payload.lockTitle} ${payload.lockBody}`).not.toMatch(/Ana|Exemplo|\+55|telefone/i);
    expect(payload.lockBody).toBe("Você tem um aviso no aplicativo.");

    const removed: string[] = [];
    const pending = [{
      ...notice("birthday:ana"),
      body,
      sentAt: null,
      claimedAt: null,
      pushReceipts: [] as string[],
      createdAt: new Date(),
    }];
    send.mockRejectedValueOnce(Object.assign(new Error("gone"), { statusCode: 410 }));
    const result = await deliverOfficialNotices({
      appNotice: {
        createMany: async () => ({ count: 0 }),
        findMany: async () => pending,
        updateMany: async () => ({ count: 1 }),
        update: async () => ({}),
      },
      rosterPushSubscription: {
        findMany: async () => [{
          endpoint: "https://fcm.googleapis.com/fcm/send/dispositivo",
          p256dh: "key", auth: "auth", churchId: "riacho", personId: "ana",
        }],
        deleteMany: async ({ where }) => { removed.push(where.endpoint); return { count: 1 }; },
      },
    }, "riacho", new Date(), {
      ROSTER_PUSH_ENABLED: "true",
      ROSTER_VAPID_PUBLIC_KEY: "public",
      ROSTER_VAPID_PRIVATE_KEY: "private",
      ROSTER_VAPID_SUBJECT: "mailto:teste@example.test",
    });
    expect(result.attempted).toBe(1);
    expect(result.delivered).toBe(0);
    expect(removed).toEqual(["https://fcm.googleapis.com/fcm/send/dispositivo"]);
    const sent = JSON.parse(String(send.mock.calls.at(-1)?.[1]));
    expect(sent.lockBody).toBe("Você tem um aviso no aplicativo.");
    expect(JSON.stringify(sent)).not.toMatch(/Ana|Exemplo|\+55/);
    expect(endpointAllowed("http://fcm.googleapis.com/fcm/send/aberto")).toBe(false);
    expect(endpointAllowed("https://evil.example/push")).toBe(false);
    send.mockRestore();
  });

  it("reentrega o que falhou e não repete o que o dispositivo já aceitou", async () => {
    const send = jest.spyOn(webPush, "sendNotification")
      .mockRejectedValueOnce(Object.assign(new Error("later"), { statusCode: 503 }))
      .mockResolvedValueOnce({ statusCode: 201 } as Awaited<ReturnType<typeof webPush.sendNotification>>);
    const updates: Array<Record<string, unknown>> = [];
    const row = {
      ...notice("event:1"),
      sentAt: null as Date | null,
      claimedAt: null as Date | null,
      pushReceipts: [] as string[],
      createdAt: new Date(),
    };
    const db = {
      appNotice: {
        createMany: async () => ({ count: 0 }),
        findMany: async () => [row],
        updateMany: async ({ where }: { where: { OR?: Array<{ claimedAt?: { lt?: Date } | null }> } }) => {
          const staleBefore = where.OR?.find(item => item?.claimedAt && typeof item.claimedAt === "object" && "lt" in item.claimedAt)?.claimedAt?.lt;
          if (row.claimedAt && staleBefore && row.claimedAt >= staleBefore) return { count: 0 };
          return { count: 1 };
        },
        update: async ({ data }: { data: Record<string, unknown> }) => { updates.push(data); return {}; },
      },
      rosterPushSubscription: {
        findMany: async () => [{
          endpoint: "https://updates.push.services.mozilla.com/wpush/v2/qa",
          p256dh: "key", auth: "auth", churchId: "riacho", personId: "ana",
        }],
        deleteMany: async () => ({ count: 0 }),
      },
    };
    const env = {
      ROSTER_PUSH_ENABLED: "true", ROSTER_VAPID_PUBLIC_KEY: "public",
      ROSTER_VAPID_PRIVATE_KEY: "private", ROSTER_VAPID_SUBJECT: "mailto:teste@example.test",
    };
    const first = await deliverOfficialNotices(db, "riacho", new Date("2026-12-03T12:00:00.000Z"), env);
    expect(first.delivered).toBe(0);
    expect(updates[0]?.sentAt).toBeUndefined();
    row.pushReceipts = [];
    row.claimedAt = new Date("2026-12-03T12:00:00.000Z");
    const tooSoon = await deliverOfficialNotices(db, "riacho", new Date("2026-12-03T12:05:00.000Z"), env);
    expect(tooSoon.delivered).toBe(0);
    expect(send).toHaveBeenCalledTimes(1);
    row.claimedAt = new Date("2026-12-03T12:00:00.000Z");
    const retried = await deliverOfficialNotices(db, "riacho", new Date("2026-12-03T12:20:00.000Z"), env);
    expect(retried.delivered).toBe(1);
    expect(updates.at(-1)?.sentAt).toBeInstanceOf(Date);
    send.mockRestore();
  });
});

function notice(id: string) {
  return {
    id, organizationId: "org", churchId: "riacho", recipientPersonId: "ana",
    kind: "birthday" as const, title: "Mensagem", body: "Texto interno", path: "/app/servir/meu-espaco/",
  };
}

function store(rows: Array<{ id: string }>) {
  return {
    appNotice: {
      createMany: async () => ({ count: rows.length }),
      findMany: async () => [],
      updateMany: async () => ({ count: 0 }),
      update: async () => ({}),
    },
  };
}
