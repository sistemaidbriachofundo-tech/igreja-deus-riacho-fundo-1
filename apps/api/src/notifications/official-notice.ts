import { createHash } from "node:crypto";
import webPush from "web-push";

export const LOCK_TITLE = "ID Riacho 1";
export const LOCK_BODY = "Você tem um aviso no aplicativo.";

export type OfficialKind = "birthday" | "birthday-care" | "event" | "confirmation" | "notice";

export type OfficialNotice = {
  id: string;
  organizationId: string;
  churchId: string;
  recipientPersonId: string;
  kind: OfficialKind;
  title: string;
  body: string;
  path: string;
};

type StoredNotice = OfficialNotice & {
  sentAt: Date | null;
  claimedAt: Date | null;
  pushReceipts: string[];
  createdAt: Date;
};

type Device = { endpoint: string; p256dh: string; auth: string; churchId: string; personId: string };

export type NoticeStore = {
  appNotice?: {
    createMany: (args: { data: OfficialNotice[]; skipDuplicates: boolean }) => Promise<{ count: number }>;
    findMany: (args: { where: Record<string, unknown>; orderBy?: unknown; take?: number }) => Promise<StoredNotice[]>;
    updateMany: (args: { where: Record<string, unknown>; data: Record<string, unknown> }) => Promise<{ count: number }>;
    update: (args: { where: { id: string }; data: Record<string, unknown> }) => Promise<unknown>;
  };
  rosterPushSubscription?: {
    findMany: (args: { where: { churchId: string; personId: string } }) => Promise<Device[]>;
    deleteMany: (args: { where: { endpoint: string; churchId: string; personId: string } }) => Promise<unknown>;
  };
};

const DAY = 86_400_000;
const PUSH_HOSTS = new Set(["fcm.googleapis.com", "updates.push.services.mozilla.com", "web.push.apple.com"]);

export function pushConfig(env: NodeJS.ProcessEnv = process.env) {
  const publicKey = env.ROSTER_VAPID_PUBLIC_KEY;
  const privateKey = env.ROSTER_VAPID_PRIVATE_KEY;
  const subject = env.ROSTER_VAPID_SUBJECT;
  return publicKey && privateKey && subject && env.ROSTER_PUSH_ENABLED === "true"
    ? { subject, publicKey, privateKey }
    : null;
}

/** O que a tela bloqueada pode mostrar. Sem nome, telefone ou detalhe pastoral. */
export function lockPayload(notice: { id: string; path: string }) {
  return { id: notice.id, path: notice.path, lockTitle: LOCK_TITLE, lockBody: LOCK_BODY };
}

export function endpointAllowed(endpoint: string) {
  try {
    const url = new URL(endpoint);
    return url.protocol === "https:" && !url.username && !url.password && !url.port && !url.hash &&
      (PUSH_HOSTS.has(url.hostname) || url.hostname.endsWith(".notify.windows.com"));
  } catch {
    return false;
  }
}

export async function saveOfficialNotices(db: NoticeStore, notices: OfficialNotice[]) {
  if (!notices.length || !db.appNotice?.createMany) return { created: 0 };
  const result = await db.appNotice.createMany({ data: notices, skipDuplicates: true });
  return { created: result.count };
}

export async function deliverOfficialNotices(db: NoticeStore, churchId: string, now = new Date(), env: NodeJS.ProcessEnv = process.env) {
  const config = pushConfig(env);
  if (!config || !db.appNotice?.findMany || !db.rosterPushSubscription?.findMany) {
    return { delivered: 0, attempted: 0, configured: Boolean(config) };
  }
  const claimable = { sentAt: null, OR: [{ claimedAt: null }, { claimedAt: { lt: new Date(+now - 10 * 60_000) } }] };
  const notices = await db.appNotice.findMany({
    where: { churchId, ...claimable, createdAt: { gte: new Date(+now - DAY) } },
    orderBy: { createdAt: "asc" },
    take: 20,
  });
  let delivered = 0;
  let attempted = 0;
  for (const notice of notices) {
    const claim = await db.appNotice.updateMany({ where: { id: notice.id, ...claimable }, data: { claimedAt: now } });
    if (!claim.count) continue;
    const devices = (await db.rosterPushSubscription.findMany({ where: { churchId, personId: notice.recipientPersonId } }))
      .filter(device => endpointAllowed(device.endpoint));
    const receipts = new Set(notice.pushReceipts);
    const pending = devices.flatMap(device => {
      const key = createHash("sha256").update(device.endpoint).digest("hex");
      return receipts.has(key) ? [] : [{ device, key }];
    });
    if (!pending.length) continue;
    attempted += pending.length;
    const payload = JSON.stringify(lockPayload(notice));
    const results = await Promise.all(pending.map(async ({ device, key }) => {
      try {
        await webPush.sendNotification(
          { endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } },
          payload,
          { TTL: 900, timeout: 3000, vapidDetails: config },
        );
        receipts.add(key);
        return "accepted" as const;
      } catch (error) {
        const status = (error as { statusCode?: number }).statusCode;
        if ((status === 404 || status === 410) && db.rosterPushSubscription?.deleteMany) {
          await db.rosterPushSubscription.deleteMany({ where: { endpoint: device.endpoint, churchId: device.churchId, personId: device.personId } });
          return "removed" as const;
        }
        return "retry" as const;
      }
    }));
    await db.appNotice.update({
      where: { id: notice.id },
      data: { pushReceipts: [...receipts], ...(!results.includes("retry") ? { sentAt: now } : {}) },
    });
    if (results.includes("accepted")) delivered += 1;
  }
  return { delivered, attempted, configured: true };
}
