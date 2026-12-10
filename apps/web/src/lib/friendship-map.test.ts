import { DF_MEMBERSHIP_REGIONS } from "@idbrf/shared";
import { describe, expect, it } from "vitest";
import { friendshipPins } from "./friendship-map";

describe("mapa dos grupos de amizade", () => {
  it("marca a região autorizada e deixa o endereço desconhecido fora do mapa", () => {
    const official = DF_MEMBERSHIP_REGIONS.find(region => region[0] === 17);
    const result = friendshipPins([
      { id: "g1", name: "Grupo Centro", address: "QS 7, Riacho Fundo I, DF" },
      { id: "g2", name: "Grupo Casa", address: "Rua particular sem localidade" },
    ]);
    expect(result.pins).toEqual([{
      id: 17, name: "Riacho Fundo I", latitude: official?.[2], longitude: official?.[3], groups: ["Grupo Centro"],
    }]);
    expect(result.unlocated).toEqual(["Grupo Casa"]);
    expect(JSON.stringify(result.pins)).not.toMatch(/Rua particular|casa 10/);
  });

  it("usa a região já calculada e não precisa do endereço", () => {
    const result = friendshipPins([
      { id: "g1", name: "Grupo Centro", region: { id: 17, name: "Riacho Fundo I", latitude: -15.88, longitude: -48.02 } },
    ]);
    expect(result.pins[0]).toMatchObject({ id: 17, name: "Riacho Fundo I", groups: ["Grupo Centro"] });
    expect(result.unlocated).toEqual([]);
    expect(JSON.stringify(result)).not.toMatch(/casa|QS /);
  });
});