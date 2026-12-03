import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readGeocoderAdapter, summarizeAddressGeocoding } from "./address-geocoder";
import { administrativeRegionPoint } from "./membership-map";

const region = administrativeRegionPoint(17);

describe("geocódigo sintético local", () => {
  it("dá coordenada própria ao endereço sintético e segura o endereço real", () => {
    const synthetic = "Rua Sintética abcd, Riacho Fundo I, Brasília DF";
    const report = summarizeAddressGeocoding([
      synthetic,
      "Rua Sem Bairro Sintetica",
      "Quadra de Exemplo, Gama, GO",
      "Guará II, DF",
      "Avenida Paulista, São Paulo SP",
      null,
    ], "local-synthetic");
    assert.equal(report.adapter, "local-synthetic");
    assert.equal(report.externalProvider, "blocked");
    assert.equal(report.syntheticLocated, 1);
    assert.equal(report.syntheticUnlocated, 2);
    assert.equal(report.realAddressesHeld, 2);
    assert.equal(report.errors, 0);
    assert.equal(report.syntheticPoints.length, 1);
    assert.notEqual(report.syntheticPoints[0]?.latitude, region?.latitude);
    assert.notEqual(report.syntheticPoints[0]?.longitude, region?.longitude);
    assert.equal(report.syntheticPoints[0]?.regionId, 17);
    assert.equal(report.syntheticPoints[0]?.precision, "synthetic-address");
    assert.doesNotMatch(JSON.stringify(report), /Sintética|Paulista|Guará|Sem Bairro|http|wa\.me/i);
  });

  it("noop não inventa ponto e o modo externo não sai do processo", () => {
    const report = summarizeAddressGeocoding(["Rua Sintética abcd, Riacho Fundo I, Brasília DF"], "noop");
    assert.equal(report.syntheticLocated, 0);
    assert.equal(report.syntheticUnlocated, 1);
    assert.deepEqual(report.syntheticPoints, []);
    assert.equal(readGeocoderAdapter({ GEOCODER_ADAPTER: "external" }), "local-synthetic");
    assert.equal(readGeocoderAdapter({ GEOCODER_ADAPTER: "noop" }), "noop");
    assert.equal(readGeocoderAdapter({}), "local-synthetic");
  });
});
