import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { randomInt } from "node:crypto";
import { hasAccess, ROLE_CODES } from "@idbrf/shared";
import type { Prisma } from "@prisma/client";
import type { AuthUser } from "../auth/types/auth-user";
import { PilotService } from "../pilot/pilot.service";
import { PrismaService } from "../prisma/prisma.service";
import {
  assertChurchLifeConfig,
  CHURCH_LIFE_CONFIG_KEY,
  POST_KINDS,
  PULSE_MOODS,
  readChurchLifeConfig,
  SUPPORT_TOPICS,
} from "./church-life-config";

type Scope = { organizationId: string; churchId: string };

const STAFF_KIDS = ["PLATFORM_ADMIN", "PASTOR", "SECRETARIA"];
const STAFF_CONTENT = ["PLATFORM_ADMIN", "PASTOR", "SECRETARIA", "EDITOR_SITE", "PUBLICADOR_SITE"];
const TREASURY = ["PLATFORM_ADMIN", "PASTOR", "TESOURARIA"];
const PASTORAL = ["PLATFORM_ADMIN", "PASTOR"];
const SUPPORT_DESK = ["PLATFORM_ADMIN", "PASTOR", "SECRETARIA"];

function roleOnChurch(actor: AuthUser, scope: Scope, roles: readonly string[]) {
  return hasAccess(actor.grants, { ...scope, roleCodes: [...roles] });
}

function clean(value: unknown, max: number, label: string) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > max) {
    throw new BadRequestException(label);
  }
  return value.trim();
}

function optionalText(value: unknown, max: number) {
  if (value == null || value === "") return null;
  if (typeof value !== "string" || value.trim().length > max) throw new BadRequestException("Texto longo demais.");
  return value.trim() || null;
}

@Injectable()
export class ChurchLifeService {
  constructor(private readonly db: PrismaService, private readonly pilot: PilotService) {}

  private async scope(actor: AuthUser): Promise<Scope> {
    const { organizationId, churchId } = await this.pilot.getPilotChurch();
    const scope = { organizationId, churchId };
    if ((actor.organizationId && actor.organizationId !== organizationId) ||
        (actor.churchId && actor.churchId !== churchId) ||
        !hasAccess(actor.grants, { ...scope, roleCodes: Object.values(ROLE_CODES) })) {
      throw new ForbiddenException();
    }
    return scope;
  }

  async publicHub() {
    const { organizationId, churchId } = await this.pilot.getPilotChurch();
    const scope = { organizationId, churchId };
    const { config } = await readChurchLifeConfig(this.db, scope);
    const [posts, accounts] = await Promise.all([
      this.db.churchLifePost.findMany({
        where: { ...scope, published: true },
        orderBy: [{ publishedAt: "desc" }, { createdAt: "desc" }],
        take: 30,
        select: { id: true, kind: true, title: true, body: true, mediaUrl: true, publishedAt: true },
      }),
      config.contribution ? this.db.churchReceivingAccount.findMany({
        where: { ...scope, active: true },
        orderBy: { displayName: "asc" },
        select: { id: true, displayName: true, pixKey: true },
      }) : Promise.resolve([]),
    ]);
    return {
      churchName: "Igreja de Deus no Riacho Fundo I",
      config,
      posts: posts.filter(post => post.kind === "NOTICE" ? config.communication : post.kind === "CONTENT" ? config.content : config.support),
      receivingAccounts: accounts,
    };
  }

  async hub(actor: AuthUser) {
    const scope = await this.scope(actor);
    const { config } = await readChurchLifeConfig(this.db, scope);
    const staffKids = roleOnChurch(actor, scope, STAFF_KIDS);
    const [posts, contributions, pulse, children, openKids, rooms, support, accounts, person] = await Promise.all([
      this.db.churchLifePost.findMany({
        where: { ...scope, published: true },
        orderBy: [{ publishedAt: "desc" }, { createdAt: "desc" }],
        take: 30,
        select: { id: true, kind: true, title: true, body: true, mediaUrl: true, publishedAt: true },
      }),
      this.db.memberContribution.findMany({
        where: { ...scope, personId: actor.personId },
        orderBy: { informedAt: "desc" },
        take: 12,
        select: { id: true, kind: true, amountCents: true, status: true, informedAt: true, confirmedAt: true },
      }),
      this.db.memberPulseCheck.findMany({
        where: { ...scope, personId: actor.personId },
        orderBy: { createdAt: "desc" },
        take: 5,
        select: { id: true, mood: true, note: true, shareWithPastoral: true, createdAt: true },
      }),
      config.kids ? this.db.person.findMany({
        where: { organizationId: scope.organizationId, isMinor: true, legalGuardianPersonId: actor.personId },
        select: { id: true, displayName: true },
        orderBy: { displayName: "asc" },
      }) : Promise.resolve([]),
      config.kids ? this.db.kidsCheckIn.findMany({
        where: {
          ...scope,
          checkedOutAt: null,
          ...(staffKids ? {} : { guardianPersonId: actor.personId }),
        },
        orderBy: { checkedInAt: "desc" },
        select: {
          id: true, pickupCode: true, checkedInAt: true, roomId: true,
          child: { select: { displayName: true } },
          room: { select: { name: true } },
        },
      }) : Promise.resolve([]),
      config.kids ? this.db.kidsRoom.findMany({
        where: { ...scope, active: true },
        orderBy: { name: "asc" },
        select: { id: true, name: true, ageLabel: true, capacity: true },
      }) : Promise.resolve([]),
      this.db.supportRequest.findMany({
        where: { ...scope, personId: actor.personId },
        orderBy: { createdAt: "desc" },
        take: 8,
        select: { id: true, topic: true, body: true, status: true, reply: true, createdAt: true, repliedAt: true },
      }),
      config.contribution ? this.db.churchReceivingAccount.findMany({
        where: { ...scope, active: true },
        orderBy: { displayName: "asc" },
        select: { id: true, displayName: true, pixKey: true },
      }) : Promise.resolve([]),
      this.db.person.findUnique({ where: { id: actor.personId }, select: { displayName: true } }),
    ]);

    return {
      churchName: "Igreja de Deus no Riacho Fundo I",
      personName: person?.displayName ?? null,
      config,
      desks: {
        content: roleOnChurch(actor, scope, STAFF_CONTENT),
        treasury: roleOnChurch(actor, scope, TREASURY),
        pastoral: roleOnChurch(actor, scope, PASTORAL),
        kids: staffKids,
        support: roleOnChurch(actor, scope, SUPPORT_DESK),
        rules: roleOnChurch(actor, scope, ["PLATFORM_ADMIN"]),
      },
      posts: posts.filter(post => post.kind === "NOTICE" ? config.communication : post.kind === "CONTENT" ? config.content : config.support),
      contributions,
      pulse,
      kids: {
        children,
        rooms,
        open: openKids.map(item => ({
          id: item.id,
          pickupCode: item.pickupCode,
          checkedInAt: item.checkedInAt,
          roomId: item.roomId,
          roomName: item.room.name,
          childName: item.child.displayName,
        })),
      },
      support,
      receivingAccounts: accounts,
    };
  }

  async config(actor: AuthUser) {
    const scope = await this.scope(actor);
    if (!roleOnChurch(actor, scope, ["PLATFORM_ADMIN"])) throw new ForbiddenException();
    return readChurchLifeConfig(this.db, scope);
  }

  async saveConfig(actor: AuthUser, body: unknown) {
    const scope = await this.scope(actor);
    if (!roleOnChurch(actor, scope, ["PLATFORM_ADMIN"])) throw new ForbiddenException();
    const input = body && typeof body === "object" ? body as { config?: unknown; expectedRevision?: string | null } : {};
    const config = assertChurchLifeConfig(input.config ?? body);
    const current = await readChurchLifeConfig(this.db, scope);
    if (input.expectedRevision !== undefined && current.revision !== input.expectedRevision) {
      throw new ConflictException("As regras foram alteradas por outra pessoa. Recarregue antes de salvar.");
    }
    await this.db.$transaction(async tx => {
      await tx.systemSettingCatalog.upsert({
        where: { key: CHURCH_LIFE_CONFIG_KEY },
        create: {
          key: CHURCH_LIFE_CONFIG_KEY,
          title: "Vida da igreja no aplicativo",
          description: "Comunicação, live, contribuição, células, Kids, sentimento, trilhas e suporte.",
          valueType: "json",
          scopeKind: "CHURCH",
          defaultJson: {},
          devJson: {},
        },
        update: {},
      });
      const now = new Date();
      await tx.systemSettingRevision.updateMany({
        where: { catalogKey: CHURCH_LIFE_CONFIG_KEY, organizationId: scope.organizationId, churchId: scope.churchId, lifecycle: "PUBLISHED" },
        data: { lifecycle: "RETIRED", effectiveUntil: now },
      });
      const revision = await tx.systemSettingRevision.create({
        data: {
          catalogKey: CHURCH_LIFE_CONFIG_KEY,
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
          action: "church.life.config.publish",
          resourceType: "system_setting",
          resourceId: revision.id,
          organizationId: scope.organizationId,
          churchId: scope.churchId,
          outcome: "SUCCESS",
        },
      });
    });
    return readChurchLifeConfig(this.db, scope);
  }

  async desk(actor: AuthUser) {
    const scope = await this.scope(actor);
    const { config, revision } = await readChurchLifeConfig(this.db, scope);
    const content = roleOnChurch(actor, scope, STAFF_CONTENT);
    const treasury = roleOnChurch(actor, scope, TREASURY);
    const pastoral = roleOnChurch(actor, scope, PASTORAL);
    const kids = roleOnChurch(actor, scope, STAFF_KIDS);
    const support = roleOnChurch(actor, scope, SUPPORT_DESK);
    if (!content && !treasury && !pastoral && !kids && !support && !roleOnChurch(actor, scope, ["PLATFORM_ADMIN"])) {
      throw new ForbiddenException();
    }
    const [posts, contributions, pulse, rooms, openKids, requests] = await Promise.all([
      content ? this.db.churchLifePost.findMany({ where: scope, orderBy: { updatedAt: "desc" }, take: 40 }) : Promise.resolve([]),
      treasury ? this.db.memberContribution.findMany({
        where: scope, orderBy: { informedAt: "desc" }, take: 40,
        include: { person: { select: { displayName: true } } },
      }) : Promise.resolve([]),
      pastoral ? this.db.memberPulseCheck.findMany({
        where: { ...scope, shareWithPastoral: true },
        orderBy: { createdAt: "desc" },
        take: 40,
        include: { person: { select: { displayName: true } } },
      }) : Promise.resolve([]),
      kids ? this.db.kidsRoom.findMany({ where: scope, orderBy: { name: "asc" } }) : Promise.resolve([]),
      kids ? this.db.kidsCheckIn.findMany({
        where: { ...scope, checkedOutAt: null },
        include: { child: { select: { displayName: true } }, room: { select: { name: true } } },
        orderBy: { checkedInAt: "desc" },
      }) : Promise.resolve([]),
      support ? this.db.supportRequest.findMany({
        where: scope, orderBy: { createdAt: "desc" }, take: 40,
        include: { person: { select: { displayName: true } } },
      }) : Promise.resolve([]),
    ]);
    return {
      config,
      revision,
      posts,
      contributions: contributions.map(item => ({
        id: item.id, kind: item.kind, amountCents: item.amountCents, status: item.status,
        note: item.note, informedAt: item.informedAt, personName: item.person.displayName,
      })),
      pulse: pulse.map(item => ({
        id: item.id, mood: item.mood, note: item.note, createdAt: item.createdAt, personName: item.person.displayName,
      })),
      rooms,
      openKids: openKids.map(item => ({
        id: item.id, childName: item.child.displayName, roomName: item.room.name,
        pickupCode: item.pickupCode, checkedInAt: item.checkedInAt,
      })),
      support: requests.map(item => ({
        id: item.id, topic: item.topic, body: item.body, status: item.status, reply: item.reply,
        createdAt: item.createdAt, personName: item.person.displayName,
      })),
    };
  }

  async savePost(actor: AuthUser, body: unknown, id?: string) {
    const scope = await this.scope(actor);
    const { config } = await readChurchLifeConfig(this.db, scope);
    if (!roleOnChurch(actor, scope, STAFF_CONTENT)) throw new ForbiddenException();
    const row = body && typeof body === "object" ? body as Record<string, unknown> : {};
    const kind = clean(row.kind, 20, "Escolha o tipo da publicação.");
    if (!(POST_KINDS as readonly string[]).includes(kind)) throw new BadRequestException("Tipo de publicação inválido.");
    if (kind === "NOTICE" && !config.communication) throw new ForbiddenException("A comunicação está desligada.");
    if (kind === "CONTENT" && !config.content) throw new ForbiddenException("O conteúdo está desligado.");
    if (kind === "GUIDE" && !config.support) throw new ForbiddenException("O guia de uso está desligado.");
    const title = clean(row.title, 120, "Informe o título.");
    const text = clean(row.body, 4000, "Informe o texto.");
    const mediaUrl = optionalText(row.mediaUrl, 300);
    if (mediaUrl && !/^https:\/\/\S+$/i.test(mediaUrl)) throw new BadRequestException("A mídia precisa de um endereço HTTPS.");
    const published = row.published === true;
    const data = {
      kind, title, body: text, mediaUrl, published,
      publishedAt: published ? new Date() : null,
    };
    if (!id) {
      return this.db.churchLifePost.create({
        data: { ...scope, ...data, createdByUserId: actor.userId },
      });
    }
    const existing = await this.db.churchLifePost.findFirst({ where: { id, ...scope } });
    if (!existing) throw new NotFoundException("Publicação não encontrada.");
    return this.db.churchLifePost.update({ where: { id }, data });
  }

  async informContribution(actor: AuthUser, body: unknown) {
    const scope = await this.scope(actor);
    const { config } = await readChurchLifeConfig(this.db, scope);
    if (!config.contribution) throw new ForbiddenException("A contribuição está desligada nas regras da igreja.");
    const row = body && typeof body === "object" ? body as Record<string, unknown> : {};
    const kind = clean(row.kind, 40, "Escolha o tipo de contribuição.");
    if (!config.contributionKinds.includes(kind)) throw new BadRequestException("Esse tipo de contribuição não está nas regras da igreja.");
    const amountCents = typeof row.amountCents === "number" ? row.amountCents : Number(row.amountCents);
    if (!Number.isInteger(amountCents) || amountCents < 100 || amountCents > 50_000_000) {
      throw new BadRequestException("Informe um valor entre R$ 1,00 e R$ 500.000,00.");
    }
    const note = optionalText(row.note, 240);
    let receivingAccountId: string | null = null;
    if (typeof row.receivingAccountId === "string" && row.receivingAccountId) {
      const account = await this.db.churchReceivingAccount.findFirst({
        where: { id: row.receivingAccountId, ...scope, active: true },
        select: { id: true },
      });
      if (!account) throw new BadRequestException("A conta de recebimento não está disponível.");
      receivingAccountId = account.id;
    }
    return this.db.memberContribution.create({
      data: { ...scope, personId: actor.personId, kind, amountCents, note, receivingAccountId, status: "INFORMED" },
    });
  }

  async confirmContribution(actor: AuthUser, id: string) {
    const scope = await this.scope(actor);
    if (!roleOnChurch(actor, scope, TREASURY)) throw new ForbiddenException();
    const current = await this.db.memberContribution.findFirst({ where: { id, ...scope } });
    if (!current) throw new NotFoundException("Contribuição não encontrada.");
    if (current.status === "CONFIRMED") return current;
    if (current.status !== "INFORMED") throw new ConflictException("Esta contribuição não pode ser confirmada.");
    return this.db.memberContribution.update({
      where: { id },
      data: { status: "CONFIRMED", confirmedAt: new Date(), confirmedByUserId: actor.userId },
    });
  }

  async savePulse(actor: AuthUser, body: unknown) {
    const scope = await this.scope(actor);
    const { config } = await readChurchLifeConfig(this.db, scope);
    if (!config.pulse) throw new ForbiddenException("O sentimento do membro está desligado.");
    const row = body && typeof body === "object" ? body as Record<string, unknown> : {};
    const mood = clean(row.mood, 40, "Escolha como você está.");
    if (!(PULSE_MOODS as readonly string[]).includes(mood)) throw new BadRequestException("Sentimento inválido.");
    return this.db.memberPulseCheck.create({
      data: {
        ...scope,
        personId: actor.personId,
        mood,
        note: optionalText(row.note, 400),
        shareWithPastoral: row.shareWithPastoral === true,
      },
    });
  }

  async saveRoom(actor: AuthUser, body: unknown) {
    const scope = await this.scope(actor);
    const { config } = await readChurchLifeConfig(this.db, scope);
    if (!config.kids || !roleOnChurch(actor, scope, STAFF_KIDS)) throw new ForbiddenException();
    const row = body && typeof body === "object" ? body as Record<string, unknown> : {};
    const capacity = typeof row.capacity === "number" ? row.capacity : Number(row.capacity);
    if (!Number.isInteger(capacity) || capacity < 1 || capacity > 200) throw new BadRequestException("Informe a capacidade da sala.");
    return this.db.kidsRoom.create({
      data: {
        ...scope,
        name: clean(row.name, 60, "Informe o nome da sala."),
        ageLabel: clean(row.ageLabel, 40, "Informe a faixa etária."),
        capacity,
      },
    });
  }

  async checkIn(actor: AuthUser, body: unknown) {
    const scope = await this.scope(actor);
    const { config } = await readChurchLifeConfig(this.db, scope);
    if (!config.kids) throw new ForbiddenException("Kids está desligado nas regras da igreja.");
    const row = body && typeof body === "object" ? body as Record<string, unknown> : {};
    const childPersonId = clean(row.childPersonId, 40, "Escolha a criança.");
    const roomId = clean(row.roomId, 40, "Escolha a sala.");
    const child = await this.db.person.findFirst({
      where: { id: childPersonId, organizationId: scope.organizationId, isMinor: true },
      select: { id: true, legalGuardianPersonId: true },
    });
    if (!child) throw new NotFoundException("Criança não encontrada.");
    const staff = roleOnChurch(actor, scope, STAFF_KIDS);
    const guardian = child.legalGuardianPersonId === actor.personId;
    if (!guardian && !staff) throw new ForbiddenException("Só o responsável ou a equipe Kids faz o check-in.");
    if (config.kidsRequireGuardian && !child.legalGuardianPersonId) {
      throw new BadRequestException("Cadastre o responsável legal antes do check-in.");
    }
    const room = await this.db.kidsRoom.findFirst({ where: { id: roomId, ...scope, active: true } });
    if (!room) throw new NotFoundException("Sala não encontrada.");
    const open = await this.db.kidsCheckIn.findFirst({ where: { ...scope, childPersonId, checkedOutAt: null } });
    if (open) throw new ConflictException("Esta criança já está na sala.");
    const occupied = await this.db.kidsCheckIn.count({ where: { roomId, checkedOutAt: null } });
    if (occupied >= room.capacity) throw new ConflictException("A sala está na capacidade.");
    return this.db.kidsCheckIn.create({
      data: {
        ...scope,
        roomId,
        childPersonId,
        guardianPersonId: child.legalGuardianPersonId ?? actor.personId,
        pickupCode: String(randomInt(100000, 1000000)),
      },
    });
  }

  async checkOut(actor: AuthUser, id: string, body: unknown) {
    const scope = await this.scope(actor);
    const { config } = await readChurchLifeConfig(this.db, scope);
    if (!config.kids) throw new ForbiddenException("Kids está desligado nas regras da igreja.");
    const row = body && typeof body === "object" ? body as Record<string, unknown> : {};
    const code = clean(row.pickupCode, 6, "Informe o código de retirada.");
    const current = await this.db.kidsCheckIn.findFirst({ where: { id, ...scope } });
    if (!current) throw new NotFoundException("Check-in não encontrado.");
    if (current.checkedOutAt) return current;
    const staff = roleOnChurch(actor, scope, STAFF_KIDS);
    if (!staff && current.guardianPersonId !== actor.personId) throw new ForbiddenException();
    if (current.pickupCode !== code) throw new ForbiddenException("Código de retirada incorreto.");
    return this.db.kidsCheckIn.update({ where: { id }, data: { checkedOutAt: new Date() } });
  }

  async openSupport(actor: AuthUser, body: unknown) {
    const scope = await this.scope(actor);
    const { config } = await readChurchLifeConfig(this.db, scope);
    if (!config.support) throw new ForbiddenException("O suporte está desligado nas regras da igreja.");
    const row = body && typeof body === "object" ? body as Record<string, unknown> : {};
    const topic = clean(row.topic, 40, "Escolha o assunto.");
    if (!(SUPPORT_TOPICS as readonly string[]).includes(topic)) throw new BadRequestException("Assunto inválido.");
    return this.db.supportRequest.create({
      data: { ...scope, personId: actor.personId, topic, body: clean(row.body, 1200, "Descreva o pedido."), status: "OPEN" },
    });
  }

  async replySupport(actor: AuthUser, id: string, body: unknown) {
    const scope = await this.scope(actor);
    if (!roleOnChurch(actor, scope, SUPPORT_DESK)) throw new ForbiddenException();
    const row = body && typeof body === "object" ? body as Record<string, unknown> : {};
    const current = await this.db.supportRequest.findFirst({ where: { id, ...scope } });
    if (!current) throw new NotFoundException("Pedido não encontrado.");
    return this.db.supportRequest.update({
      where: { id },
      data: {
        reply: clean(row.reply, 1200, "Escreva a resposta."),
        status: "ANSWERED",
        repliedAt: new Date(),
        repliedByUserId: actor.userId,
      },
    });
  }
}
