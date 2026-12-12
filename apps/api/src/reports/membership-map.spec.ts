import { DF_MEMBERSHIP_REGIONS } from "@idbrf/shared";
import { buildMembershipMap, membershipRegionId } from "./membership-map";

describe("Mapa da Membresia", () => {
  it.each([
    ["QS 12, Riacho Fundo I, Brasília/DF", 17],
    ["Rua exemplo - bairro Riacho Fundo 2 - DF", 21],
    ["Quadra de Exemplo, Guará II", 10],
    ["Quadra de Exemplo, Areal, Águas Claras, Brasília", 20],
    ["Quadra de Exemplo, Sudoeste/Octogonal", 22],
    ["Rua exemplo, Água Quente DF", 35],
    ["QN 14 conjunto 5 casa 10 Riacho Fundo I Brasília DF", 17],
    ["Rua Riacho Fundo I, Brasília", undefined],
    ["Riacho Fundo I, Riacho Fundo II, DF", undefined],
    ["Quadra de Exemplo, Gama, GO", undefined],
    ["Brasília, DF, 70000-000", undefined],
    [null, undefined],
  ])("classifica %s apenas com uma região identificável", (address, region) => {
    expect(membershipRegionId(address)).toBe(region);
  });

  it("entrega contagens por vínculo e lista nome e endereço de cada região", () => {
    const row = (address: string | null, status = "ACTIVE") => ({ status, person: { id: address ?? "sem", displayName: "Pessoa mapa", address } });
    const report = buildMembershipMap([
      ...Array.from({ length: 6 }, (_, i) => row(`Quadra fictícia ${i}, Riacho Fundo I, DF`)),
      row("Rua de Exemplo, Guará II"), row("Areal"), row("QNL s/n"), row(null),
      row("Recanto das Emas", "PENDING_ADMISSION"),
      row("Riacho Fundo I", "INACTIVE"),
      row("Riacho Fundo I", "TRANSFERRED"),
    ]);

    expect(report.ACTIVE.regions.map(region => [region.id, region.name, region.count])).toEqual([
      [17, "Riacho Fundo I", 6],
      [10, "Guará", 1],
      [20, "Águas Claras", 1],
    ]);
    expect(report.ACTIVE.pending).toBe(2);
    expect(report.ACTIVE.grouped).toBe(0);
    expect(report.ACTIVE.located).toBe(8);
    expect(report.ACTIVE.unlocated).toBe(2);
    expect(report.ACTIVE.individualCoordinates).toBe(0);
    expect(report.PENDING_ADMISSION.regions.map(region => [region.name, region.count])).toEqual([["Recanto das Emas", 1]]);
    expect(report.PENDING_ADMISSION.grouped).toBe(0);
    expect(report.INACTIVE.regions.map(region => [region.name, region.count])).toEqual([["Riacho Fundo I", 1]]);
    expect(report.INACTIVE.grouped).toBe(0);
    const official = new Set(DF_MEMBERSHIP_REGIONS.map(([, , latitude, longitude]) => `${latitude},${longitude}`));
    for (const region of report.ACTIVE.regions) {
      expect(official.has(`${region.latitude},${region.longitude}`)).toBe(true);
    }
    expect(report.ACTIVE.regions[0]?.residents?.[0]).toEqual(expect.objectContaining({ displayName: "Pessoa mapa", address: expect.any(String) }));
    expect(JSON.stringify(report)).not.toMatch(/TRANSFERRED/);
  });

  it("agrega as regiões demonstrativas sem casa e sem geocódigo", () => {
    const row = (address: string) => ({ status: "ACTIVE", person: { address } });
    const distribution = [
      ["Riacho Fundo I", 45],
      ["Riacho Fundo II", 20],
      ["Núcleo Bandeirante", 15],
      ["Recanto das Emas", 15],
      ["Guará", 10],
      ["Samambaia", 10],
      ["Águas Claras", 10],
    ] as const;
    const report = buildMembershipMap([
      ...distribution.flatMap(([name, count]) => Array.from({ length: count }, () => row(`Região demonstrativa sem casa, ${name}`))),
      ...Array.from({ length: 546 }, () => ({ status: "ACTIVE", person: { address: null } })),
    ]);
    expect(report.ACTIVE.regions.map(region => [region.name, region.count])).toEqual([
      ["Riacho Fundo I", 45],
      ["Riacho Fundo II", 20],
      ["Núcleo Bandeirante", 15],
      ["Recanto das Emas", 15],
      ["Guará", 10],
      ["Samambaia", 10],
      ["Águas Claras", 10],
    ]);
    expect(report.ACTIVE.located).toBe(125);
    expect(report.ACTIVE.unlocated).toBe(546);
    expect(report.ACTIVE.regions.every(region => Number.isFinite(region.latitude) && region.precision === "administrative-region")).toBe(true);
    expect(report.ACTIVE.individualCoordinates).toBe(0);
    expect(JSON.stringify(report)).not.toMatch(/casa |geocod|provider|rf1qa/i);
  });
});
