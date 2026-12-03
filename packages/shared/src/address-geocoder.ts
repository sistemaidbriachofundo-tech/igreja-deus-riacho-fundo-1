import {
  administrativeRegionPoint, locateAdministrativeRegion, type MembershipMapResponse,
} from "./membership-map";

export const GEOCODER_ADAPTERS = ["local-synthetic", "noop"] as const;
export type GeocoderAdapter = (typeof GEOCODER_ADAPTERS)[number];

export const EXTERNAL_GEOCODER_BLOCK_REASON =
  "Nenhum provedor externo de geocódigo está autorizado. Endereços não saem deste processo. A alternativa é o adaptador local, só para endereços sintéticos.";

const SYNTHETIC = /sint[eé]tic|exemplo|fict[ií]ci|qa[_ -]/i;

export type SyntheticGeocodePoint = {
  latitude: number;
  longitude: number;
  precision: "synthetic-address";
  regionId: number;
};

export type AddressGeocodingReport = {
  adapter: GeocoderAdapter;
  externalProvider: "blocked";
  externalBlockReason: string;
  syntheticLocated: number;
  syntheticUnlocated: number;
  realAddressesHeld: number;
  errors: number;
  syntheticPoints: SyntheticGeocodePoint[];
};

export function isSyntheticAddress(address: string) {
  return SYNTHETIC.test(address);
}

function offset(address: string, latitude: number, longitude: number) {
  let hash = 2166136261;
  for (const char of address) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  const latShift = ((hash % 180) - 90) / 100000;
  const lngShift = (((hash >>> 8) % 180) - 90) / 100000;
  let nextLat = Number((latitude + (latShift === 0 ? 0.00021 : latShift)).toFixed(6));
  let nextLng = Number((longitude + (lngShift === 0 ? 0.00021 : lngShift)).toFixed(6));
  if (nextLat === latitude) nextLat = Number((latitude + 0.00021).toFixed(6));
  if (nextLng === longitude) nextLng = Number((longitude + 0.00021).toFixed(6));
  return { latitude: nextLat, longitude: nextLng };
}

/** Coordenada só de endereço sintético já associado a uma região. Não consulta a rede. */
export function geocodeSyntheticAddress(address: string): SyntheticGeocodePoint | null {
  if (!isSyntheticAddress(address)) return null;
  const region = administrativeRegionPoint(locateAdministrativeRegion(address));
  if (!region) return null;
  return { ...offset(address, region.latitude, region.longitude), precision: "synthetic-address", regionId: region.id };
}

export function summarizeAddressGeocoding(
  addresses: readonly (string | null | undefined)[],
  adapter: GeocoderAdapter,
): AddressGeocodingReport {
  const report: AddressGeocodingReport = {
    adapter,
    externalProvider: "blocked",
    externalBlockReason: EXTERNAL_GEOCODER_BLOCK_REASON,
    syntheticLocated: 0,
    syntheticUnlocated: 0,
    realAddressesHeld: 0,
    errors: 0,
    syntheticPoints: [],
  };
  for (const address of addresses) {
    if (!address?.trim()) continue;
    if (!isSyntheticAddress(address) || adapter === "noop") {
      if (isSyntheticAddress(address)) report.syntheticUnlocated += 1;
      else report.realAddressesHeld += 1;
      continue;
    }
    const point = geocodeSyntheticAddress(address);
    if (!point) {
      report.syntheticUnlocated += 1;
      continue;
    }
    report.syntheticLocated += 1;
    report.syntheticPoints.push(point);
  }
  return report;
}

/** `external` e qualquer outro valor permanecem no adaptador local. Nada é buscado fora. */
export function readGeocoderAdapter(env: { GEOCODER_ADAPTER?: string } = {}): GeocoderAdapter {
  return env.GEOCODER_ADAPTER?.trim() === "noop" ? "noop" : "local-synthetic";
}

export type MembershipMapPayload = MembershipMapResponse & { geocoding: AddressGeocodingReport };
