import { ConflictException, NotFoundException } from "@nestjs/common";
import { LEGACY_QA_FRIENDSHIP_SNAPSHOT } from "@idbrf/shared";
import { GroupRequestsService } from "./group-requests.service";
import type { AuthUser } from "../auth/types/auth-user";

describe("GroupRequestsService", () => {
  const pilot = { organizationId: "org1", churchId: "church-rf1" };
  const membro: AuthUser = {
    userId: "u-mem", personId: "p-mem", email: "membro@example.test",
    grants: [{ roleCode: "MEMBRO", organizationId: "org1", churchId: "church-rf1" }],
  };
  const serviceFor = (db: object) => new GroupRequestsService(
    db as never,
    { getPilotChurch: jest.fn().mockResolvedValue(pilot) } as never,
  );

  it("lista o publicado sem telefone válido e não devolve endereço de grupo alheio", async () => {
    const rows = LEGACY_QA_FRIENDSHIP_SNAPSHOT.map(group => ({
      ...group, photoUrl: null, leader: { displayName: "Responsável" }, members: [], joinRequests: [],
    }));
    const findMany = jest.fn().mockResolvedValue(rows);
    const catalog = await serviceFor({ smallGroup: { findMany } }).catalog(membro);
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        OR: expect.arrayContaining([{ publicListed: true }]),
      }),
    }));
    expect(catalog.groups.map(group => group.name)).toEqual(["Grupo Centro"]);
    expect(catalog.groups[0]).toMatchObject({
      contactWhatsApp: null,
      meetingAddress: null,
      approximateLabel: "Ponto aproximado · Riacho Fundo I",
      meetsAtHint: "terça, 19h30",
    });
    expect(JSON.stringify(catalog)).not.toMatch(/casa 10|casa 4|Grupo Norte|não informado|99999|5561999990000|98888/);
  });

  it("pede participação no publicado sem telefone e responde igual para grupo privado ou inexistente", async () => {
    const published = LEGACY_QA_FRIENDSHIP_SNAPSHOT.find(group => group.publicListed);
    const createMany = jest.fn().mockResolvedValue({ count: 1 });
    const findUnique = jest.fn().mockResolvedValue({ status: "PENDING" });
    const findFirst = jest.fn()
      .mockResolvedValueOnce({ id: membro.personId })
      .mockResolvedValueOnce({ publicListed: true, leaderPersonId: published?.leaderPersonId, members: [] });
    const service = serviceFor({ person: { findFirst }, smallGroup: { findFirst }, smallGroupJoinRequest: { createMany, findUnique } });
    await expect(service.request(membro, "qa-legado-6")).resolves.toEqual({ status: "PENDING" });
    expect(createMany).toHaveBeenCalledWith({ data: [{ groupId: "qa-legado-6", personId: "p-mem" }], skipDuplicates: true });

    findFirst.mockReset();
    findFirst.mockResolvedValueOnce({ id: membro.personId }).mockResolvedValueOnce(null);
    await expect(service.request(membro, "ausente")).rejects.toBeInstanceOf(NotFoundException);
    findFirst.mockResolvedValueOnce({ id: membro.personId }).mockResolvedValueOnce({
      publicListed: false, leaderPersonId: "ldr-1", members: [],
    });
    await expect(service.request(membro, "qa-legado-1")).rejects.toThrow("Grupo indisponível.");
  });

  it("deixa o convidado ativo pedir participação sem virar membro nem ver endereço", async () => {
    const convidado: AuthUser = {
      userId: "u-conv", personId: "p-conv", email: "convidado@example.test",
      grants: [{ roleCode: "CONVIDADO", organizationId: "org1", churchId: "church-rf1" }],
    };
    const createMany = jest.fn().mockResolvedValue({ count: 1 });
    const personUpdate = jest.fn();
    const grantCreate = jest.fn();
    const memberCreate = jest.fn(() => { throw new Error("convidado não vira integrante"); });
    const findUnique = jest.fn().mockResolvedValue({ status: "PENDING" });
    const findFirst = jest.fn()
      .mockResolvedValueOnce({ id: convidado.personId })
      .mockResolvedValueOnce({ publicListed: true, leaderPersonId: "ldr-6", members: [] });
    const service = serviceFor({
      person: { findFirst, update: personUpdate },
      userRoleGrant: { create: grantCreate },
      smallGroup: { findFirst, findMany: jest.fn().mockResolvedValue([{
        id: "qa-legado-6", name: "Grupo Centro", meetsAtHint: "terça, 19h30", leaderPersonId: "ldr-6",
        photoUrl: null, publicListed: true, meetingAddress: "QS 7 conjunto 8 casa 4", contactWhatsApp: "(61) 99999-0000",
        leader: { displayName: "Responsável" }, members: [], joinRequests: [],
      }]) },
      smallGroupJoinRequest: { createMany, findUnique },
      smallGroupMember: { createMany: memberCreate },
    });
    await expect(service.request(convidado, "qa-legado-6")).resolves.toEqual({ status: "PENDING" });
    expect(memberCreate).not.toHaveBeenCalled();
    expect(personUpdate).not.toHaveBeenCalled();
    expect(grantCreate).not.toHaveBeenCalled();
    await expect(service.inbox(convidado)).resolves.toEqual([]);
    const catalog = await service.catalog(convidado);
    expect(catalog.groups[0]).toMatchObject({ status: null, meetingAddress: null, contactWhatsApp: null });
    expect(JSON.stringify(catalog)).not.toContain("casa 4");

    findFirst.mockResolvedValueOnce({ id: convidado.personId }).mockResolvedValueOnce({
      publicListed: false, leaderPersonId: "ldr-1", members: [],
    });
    await expect(service.request(convidado, "qa-legado-1")).rejects.toThrow("Grupo indisponível.");

    findFirst.mockReset();
    findFirst.mockResolvedValueOnce(null);
    await expect(service.request(convidado, "qa-legado-6")).rejects.toThrow(/cadastro precisa estar ativo na congregação.*secretaria reativa.*sem transformar o convidado em membro/s);
    expect(createMany).toHaveBeenCalledTimes(1);
  });

  it("grupo publicado sem telefone autorizado continua visível e não inventa WhatsApp", async () => {
    const published = LEGACY_QA_FRIENDSHIP_SNAPSHOT.find(group => group.publicListed);
    const rows = [{
      ...published, contactWhatsApp: "não informado", photoUrl: null,
      leader: { displayName: "Responsável" }, members: [], joinRequests: [],
    }];
    const catalog = await serviceFor({ smallGroup: { findMany: jest.fn().mockResolvedValue(rows) } }).catalog(membro);
    expect(catalog.groups).toHaveLength(1);
    expect(catalog.groups[0]).toMatchObject({ name: "Grupo Centro", contactWhatsApp: null });
  });

  it("número formatado sem consentimento não sai no catálogo, nem para quem já participa", async () => {
    const row = {
      id: "qa-legado-6", name: "Grupo Centro", meetsAtHint: "terça, 19h30", leaderPersonId: "ldr-6",
      photoUrl: null, publicListed: true, meetingAddress: "QS 7 conjunto 8 casa 4",
      contactWhatsApp: "(61) 98888-3333",
      leader: { displayName: "Responsável" }, members: [{ id: "m1" }], joinRequests: [],
    };
    const catalog = await serviceFor({ smallGroup: { findMany: jest.fn().mockResolvedValue([row]) } }).catalog(membro);
    expect(catalog.groups[0]).toMatchObject({ status: "MEMBER", contactWhatsApp: null });
    expect(catalog.groups[0].meetingAddress).toContain("casa 4");
    expect(JSON.stringify(catalog)).not.toMatch(/98888|5561988883333/);
  });

  it("não abre pedido em grupo publicado sem responsável", async () => {
    const findFirst = jest.fn()
      .mockResolvedValueOnce({ id: membro.personId })
      .mockResolvedValueOnce({ publicListed: true, leaderPersonId: null, members: [] });
    const service = serviceFor({ person: { findFirst }, smallGroup: { findFirst }, smallGroupJoinRequest: {} });
    await expect(service.request(membro, "qa-legado-6")).rejects.toBeInstanceOf(ConflictException);
  });
});
