import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DF_MEMBERSHIP_REGIONS, administrativeRegionPoint, locateAdministrativeRegion } from "./membership-map";

describe("localização por região administrativa", () => {
  it("localiza endereço sem vírgula e recusa rua, outro estado e ambiguidade", () => {
    assert.equal(locateAdministrativeRegion("QN 14 conjunto 5 casa 10 Riacho Fundo I Brasília DF"), 17);
    assert.equal(locateAdministrativeRegion("QS 12, Riacho Fundo I, Brasília/DF"), 17);
    assert.equal(locateAdministrativeRegion("Rua Riacho Fundo I, Brasília"), undefined);
    assert.equal(locateAdministrativeRegion("Quadra de Exemplo, Gama, GO"), undefined);
    assert.equal(locateAdministrativeRegion("Riacho Fundo I, Riacho Fundo II, DF"), undefined);
    assert.equal(locateAdministrativeRegion(null), undefined);
  });

  it("só devolve o centro oficial da região", () => {
    const point = administrativeRegionPoint(17);
    const official = DF_MEMBERSHIP_REGIONS.find(region => region[0] === 17);
    assert.deepEqual(point, { id: 17, name: "Riacho Fundo I", latitude: official?.[2], longitude: official?.[3] });
    assert.equal(administrativeRegionPoint(undefined), null);
    assert.equal(JSON.stringify(point), JSON.stringify({ id: point?.id, name: point?.name, latitude: point?.latitude, longitude: point?.longitude }));
  });
});
