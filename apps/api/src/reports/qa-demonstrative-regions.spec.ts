import { DF_MEMBERSHIP_REGIONS, locateAdministrativeRegion } from "@idbrf/shared";
import { planDemonstrativeRegionAddresses } from "./qa-demonstrative-regions";

describe("massa demonstrativa de regiões", () => {
  it("espalha só e-mail sintético sem endereço e não reclassifica quem já tem texto", () => {
    const blank = Array.from({ length: 451 }, (_, index) => ({
      id: `rf1qa-${index}`,
      email: `rf1qa-${index}@example.test`,
      address: null,
    }));
    const people = [
      ...blank,
      { id: "ja-tem", email: "rf1qa-pronto@example.test", address: "Região demonstrativa sem casa, Riacho Fundo I" },
      { id: "real", email: "pessoa.real@igreja.test", address: null },
      { id: "rua", email: "outra.sintetica@example.test", address: "Rua já informada, Guará" },
    ];
    const plan = planDemonstrativeRegionAddresses(people);
    expect(plan).toHaveLength(451);
    expect(plan.some(item => item.id === "ja-tem" || item.id === "real" || item.id === "rua")).toBe(false);
    expect(new Set(plan.map(item => item.address.replace("Região demonstrativa sem casa, ", "")))).toEqual(
      new Set(DF_MEMBERSHIP_REGIONS.map(([, name]) => name)),
    );
    expect(plan.every(item => locateAdministrativeRegion(item.address) !== undefined)).toBe(true);
    expect(plan.every(item => !/\d{1,5}|quadra|rua|casa \d/i.test(item.address))).toBe(true);
  });
});
