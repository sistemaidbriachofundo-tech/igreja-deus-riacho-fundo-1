import { locateAdministrativeRegion, type MembershipMapResponse } from "./membership-map";

export const GEOCODER_ADAPTERS = ["local-synthetic", "noop"] as const;
export type GeocoderAdapter = (typeof GEOCODER_ADAPTERS)[number];

export const GEOCODER_RUNTIMES = ["off", "dev", "qa"] as const;
export type GeocoderRuntime = (typeof GEOCODER_RUNTIMES)[number];

export type AddressProvenance = "fixture" | "registry";

export const REAL_GEOCODER_ABSENT_REASON =
  "Provedor de geocódigo real ausente. Nenhum endereço sai deste processo e nenhuma coordenada de casa é calculada.";

export type AddressRecord = {
  address?: string | null;
  provenance?: AddressProvenance;
};

export type AddressGeocodingReport = {
  provider: "absent";
  realGeocoded: 0;
  realBlockReason: string;
  runtime: GeocoderRuntime;
  fixtureRecognized: number;
  fixtureWithoutRegion: number;
  registryHeld: number;
};

export function readGeocoderAdapter(env: { GEOCODER_ADAPTER?: string } = {}): GeocoderAdapter {
  return env.GEOCODER_ADAPTER?.trim() === "noop" ? "noop" : "local-synthetic";
}

/** Fora de dev/qa o runtime fica desligado. O texto do endereço não escolhe o ambiente. */
export function readGeocoderRuntime(env: { GEOCODER_RUNTIME?: string } = {}): GeocoderRuntime {
  const value = env.GEOCODER_RUNTIME?.trim();
  return value === "dev" || value === "qa" ? value : "off";
}

/**
 * Separa geocódigo real, fixture e cadastro.
 * A fixture só conta com provenance explícita e runtime dev/qa.
 * Não há coordenada: deslocar um hash do texto não é geocódigo.
 */
export function summarizeAddressGeocoding(
  records: readonly AddressRecord[],
  adapter: GeocoderAdapter,
  runtime: GeocoderRuntime,
): AddressGeocodingReport {
  const report: AddressGeocodingReport = {
    provider: "absent",
    realGeocoded: 0,
    realBlockReason: REAL_GEOCODER_ABSENT_REASON,
    runtime,
    fixtureRecognized: 0,
    fixtureWithoutRegion: 0,
    registryHeld: 0,
  };
  for (const record of records) {
    const address = record.address?.trim();
    if (!address) continue;
    const fixture = record.provenance === "fixture" && runtime !== "off" && adapter !== "noop";
    if (!fixture) {
      report.registryHeld += 1;
      continue;
    }
    report.fixtureRecognized += 1;
    if (locateAdministrativeRegion(address) === undefined) report.fixtureWithoutRegion += 1;
  }
  return report;
}

export type MembershipMapPayload = MembershipMapResponse & { geocoding: AddressGeocodingReport };
