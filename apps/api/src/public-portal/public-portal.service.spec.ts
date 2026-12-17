import { NotFoundException } from "@nestjs/common";
import { LEGACY_QA_FRIENDSHIP_SNAPSHOT } from "@idbrf/shared";
import { PublicPortalService } from "./public-portal.service";

describe("PublicPortalService", () => {
  const pilot = {
    organizationId: "org1",
    churchId: "church-rf1",
    organizationSlug: "igreja-de-deus",
    churchSlug: "riacho-fundo-1",
    churchName: "Riacho Fundo I (demo)",
  };

  const ministry = {
    id: "m-jovens",
    name: "Jovens",
    slug: "jovens",
    description: "demo",
    coverImageUrl: "/img.jpg",
    galleryUrls: ["/g1.jpg"],
    scheduleText: "Sáb 19h",
    leadershipPublic: [{ displayName: "Líder", roleTitle: "Coord" }],
    participationInfo: "Venha",
    publishedAt: new Date("2026-11-05T12:00:00Z"),
  };

  const event = {
    id: "e1",
    ministryId: "m-jovens",
    name: "Encontro",
    slug: "encontro-jovens-demo",
    description: "demo",
    imageUrl: null,
    startsAt: new Date("2026-11-15T22:00:00Z"),
    endsAt: null,
    locationText: "Salão",
    featuredOnHome: true,
  };

  const cmsBlock = {
    id: "c1",
    kind: "HOME_BLOCK",
    slug: "home-boas-vindas",
    title: "Bem-vindo",
    summary: "demo",
    body: "texto",
    imageUrl: null,
    ministryId: null,
    sortOrder: 1,
    publishedAt: new Date("2026-11-05T12:00:00Z"),
  };

  it("home returns published ministries, featured events and CMS blocks", async () => {
    const banner = {
      ...cmsBlock,
      id: "b1",
      kind: "BANNER",
      slug: "banner-capa",
      title: "Capa",
    };
    const prisma = {
      ministry: { findMany: jest.fn().mockResolvedValue([ministry]) },
      portalEvent: { findMany: jest.fn().mockResolvedValue([event]) },
      cmsContent: {
        findMany: jest
          .fn()
          .mockResolvedValueOnce([cmsBlock])
          .mockResolvedValueOnce([banner]),
      },
    };
    const service = new PublicPortalService(
      prisma as never,
      {
        getPilotChurch: jest.fn().mockResolvedValue({
          ...pilot,
          churchName: "",
        }),
      } as never,
    );
    const home = await service.home();
    expect(home.ministries).toHaveLength(1);
    expect(home.featuredEvents[0].slug).toBe("encontro-jovens-demo");
    expect(home.contentBlocks[0].slug).toBe("home-boas-vindas");
    expect(home.banners[0].slug).toBe("banner-capa");
    expect(home.church.name).toBeTruthy();
    expect(prisma.ministry.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          publishStatus: "PUBLISHED",
          visibility: "PUBLIC",
        }),
      }),
    );
  });

  it("getContentBySlug only returns PUBLICADO", async () => {
    const prisma = {
      cmsContent: {
        findFirst: jest
          .fn()
          .mockResolvedValueOnce(cmsBlock)
          .mockResolvedValueOnce(null),
      },
    };
    const service = new PublicPortalService(
      prisma as never,
      { getPilotChurch: jest.fn().mockResolvedValue(pilot) } as never,
    );
    await expect(service.getContentBySlug("home-boas-vindas")).resolves.toMatchObject(
      { slug: "home-boas-vindas" },
    );
    await expect(service.getContentBySlug("rascunho")).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(service.getContentBySlug("idriacho-home-editor-live")).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(service.getContentBySlug("idriacho-home-editor-draft")).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(prisma.cmsContent.findFirst).toHaveBeenCalledTimes(2);
  });

  it("getMinistryBySlug 404 when not public", async () => {
    const prisma = {
      ministry: { findFirst: jest.fn().mockResolvedValue(null) },
    };
    const service = new PublicPortalService(
      prisma as never,
      { getPilotChurch: jest.fn().mockResolvedValue(pilot) } as never,
    );
    await expect(service.getMinistryBySlug("louvor-demo")).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it("getMinistryBySlug includes related published events and CMS", async () => {
    const prisma = {
      ministry: { findFirst: jest.fn().mockResolvedValue(ministry) },
      portalEvent: { findMany: jest.fn().mockResolvedValue([event]) },
      cmsContent: {
        findMany: jest.fn().mockResolvedValue([
          { ...cmsBlock, kind: "MINISTRY_CONTENT", slug: "jovens-trilhas" },
        ]),
      },
    };
    const service = new PublicPortalService(
      prisma as never,
      { getPilotChurch: jest.fn().mockResolvedValue(pilot) } as never,
    );
    const detail = await service.getMinistryBySlug("jovens");
    expect(detail.slug).toBe("jovens");
    expect(detail.leadership).toHaveLength(1);
    expect(detail.relatedEvents).toHaveLength(1);
    expect(detail.relatedContent[0].slug).toBe("jovens-trilhas");
  });

  it("lists and gets published events", async () => {
    const prisma = {
      portalEvent: {
        findMany: jest.fn().mockResolvedValue([event]),
        findFirst: jest
          .fn()
          .mockResolvedValueOnce(event)
          .mockResolvedValueOnce(null),
      },
    };
    const service = new PublicPortalService(
      prisma as never,
      { getPilotChurch: jest.fn().mockResolvedValue(pilot) } as never,
    );
    const list = await service.listEvents();
    expect(list.events).toHaveLength(1);
    await expect(
      service.getEventBySlug("encontro-jovens-demo"),
    ).resolves.toMatchObject({ slug: "encontro-jovens-demo" });
    await expect(service.getEventBySlug("missing")).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it("publica só o centro da região do encontro autorizado e omite grupo sem local", async () => {
    const findMany = jest.fn().mockResolvedValue([
      {
        id: "g1", name: "Grupo Centro", meetsAtHint: "terça 19h", publicListed: true,
        meetingAddress: "QS 7, Riacho Fundo I, Brasília/DF", photoUrl: null, contactWhatsApp: "5561999990000",
      },
      {
        id: "g2", name: "Grupo Sem Ponto", meetsAtHint: "quarta", publicListed: true,
        meetingAddress: "Rua sem localidade", photoUrl: null, contactWhatsApp: "5561999990001",
      },
    ]);
    const service = new PublicPortalService(
      { smallGroup: { findMany } } as never,
      { getPilotChurch: jest.fn().mockResolvedValue(pilot) } as never,
    );
    const list = await service.listGroups();
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ churchId: "church-rf1", publicListed: true }),
      select: expect.not.objectContaining({ leaderPersonId: true, contactWhatsApp: true }),
    }));
    expect(list.groups[0].meetingRegion).toMatchObject({ id: 17, name: "Riacho Fundo I" });
    expect(list.groups[0].approximateLabel).toBe("Ponto aproximado · Riacho Fundo I");
    expect(list.groups[0].contactWhatsApp).toBeNull();
    expect(list.groups[1].meetingRegion).toBeNull();
    expect(JSON.stringify(list)).not.toMatch(/personId|latitude":-15\.123|casa |QS 7|Rua sem localidade|meetingAddress|5561999990000|5561999990001/i);
  });

  it("reproduz a massa legada: publicado sem regex aparece, privado não vaza nem por id", async () => {
    const findMany = jest.fn().mockResolvedValue(LEGACY_QA_FRIENDSHIP_SNAPSHOT.map(group => ({ ...group, photoUrl: null })));
    const findFirst = jest.fn().mockResolvedValue(null);
    const service = new PublicPortalService(
      { smallGroup: { findMany, findFirst } } as never,
      { getPilotChurch: jest.fn().mockResolvedValue(pilot) } as never,
    );
    const list = await service.listGroups();
    expect(list.groups.map(group => group.name)).toEqual(["Grupo Centro"]);
    expect(list.groups[0].contactWhatsApp).toBeNull();
    expect(JSON.stringify(list)).not.toMatch(/casa 10|casa 4|Grupo Norte|não informado|meetingAddress|99999|5561999990000|98888/);
    const withoutPhone = {
      ...LEGACY_QA_FRIENDSHIP_SNAPSHOT[5], photoUrl: null, contactWhatsApp: null,
    };
    findMany.mockResolvedValueOnce([withoutPhone]);
    const open = await service.listGroups();
    expect(open.groups[0]).toMatchObject({ name: "Grupo Centro", contactWhatsApp: null, meetsAtHint: "terça, 19h30" });
    await expect(service.getGroup("qa-legado-1")).rejects.toBeInstanceOf(NotFoundException);
    expect(findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: "qa-legado-1", publicListed: true }),
      select: expect.not.objectContaining({ contactWhatsApp: true }),
    }));
  });

  it("detalhe público não devolve telefone formatado sem consentimento e some se o grupo é privado", async () => {
    const formatted = {
      id: "g-audit", name: "Grupo Centro", meetsAtHint: "terça, 19h30", publicListed: true,
      meetingAddress: "QS 7 conjunto 8 casa 4, Riacho Fundo I, Brasília/DF",
      photoUrl: null, contactWhatsApp: "(61) 98888-3333",
    };
    const findFirst = jest.fn().mockResolvedValue(formatted);
    const service = new PublicPortalService(
      { smallGroup: { findFirst } } as never,
      { getPilotChurch: jest.fn().mockResolvedValue(pilot) } as never,
    );
    const detail = await service.getGroup("g-audit");
    expect(detail).toMatchObject({ name: "Grupo Centro", contactWhatsApp: null, meetsAtHint: "terça, 19h30" });
    expect(JSON.stringify(detail)).not.toMatch(/98888|5561988883333|casa 4|QS 7/);
    findFirst.mockResolvedValueOnce({ ...formatted, publicListed: false });
    await expect(service.getGroup("g-audit")).rejects.toBeInstanceOf(NotFoundException);
  });

  it("lists public ministries", async () => {
    const prisma = {
      ministry: { findMany: jest.fn().mockResolvedValue([ministry]) },
    };
    const service = new PublicPortalService(
      prisma as never,
      { getPilotChurch: jest.fn().mockResolvedValue(pilot) } as never,
    );
    const list = await service.listMinistries();
    expect(list.ministries[0].slug).toBe("jovens");
  });
});
