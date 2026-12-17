import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readGeocoderRuntime, summarizeAddressGeocoding } from "./address-geocoder";

const exemploReal = { address: "Rua do Exemplo Real, Guará II, DF", provenance: "registry" as const };
const fixture = { address: "Rua da fixture, Riacho Fundo I, Brasília DF", provenance: "fixture" as const };
const fixtureSemRegiao = { address: "Rua sem regiao", provenance: "fixture" as const };

describe("geocódigo com proveniência explícita", () => {
  it("não trata endereço real que contém Exemplo como fixture e não calcula coordenada", () => {
    const report = summarizeAddressGeocoding([
      exemploReal,
      { address: "Quadra fictícia 1, Riacho Fundo I, DF" },
      { address: "Rua Sintética qa-1, Riacho Fundo I", provenance: "registry" },
      fixture,
    ], "local-synthetic", "off");
    assert.equal(report.provider, "absent");
    assert.equal(report.realGeocoded, 0);
    assert.equal(report.fixtureRecognized, 0);
    assert.equal(report.registryHeld, 4);
    assert.equal("points" in report, false);
    assert.doesNotMatch(JSON.stringify(report), /Exemplo|Sintética|latitude|longitude|-15/);
  });

  it("reconhece fixture só com provenance e runtime dev ou qa, sem provedor real", () => {
    const enabled = summarizeAddressGeocoding([exemploReal, fixture, fixtureSemRegiao], "local-synthetic", "qa");
    assert.equal(enabled.fixtureRecognized, 2);
    assert.equal(enabled.fixtureWithoutRegion, 1);
    assert.equal(enabled.registryHeld, 1);
    assert.equal(enabled.realGeocoded, 0);
    assert.equal(enabled.provider, "absent");
    const silenced = summarizeAddressGeocoding([fixture], "noop", "qa");
    assert.equal(silenced.fixtureRecognized, 0);
    assert.equal(silenced.registryHeld, 1);
    assert.equal(readGeocoderRuntime({ GEOCODER_RUNTIME: "external" }), "off");
    assert.equal(readGeocoderRuntime({ GEOCODER_RUNTIME: "qa" }), "qa");
    assert.equal(readGeocoderRuntime({}), "off");
  });
});
