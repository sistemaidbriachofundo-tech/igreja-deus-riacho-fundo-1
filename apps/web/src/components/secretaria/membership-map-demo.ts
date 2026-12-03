import { DF_MEMBERSHIP_REGIONS, EXTERNAL_GEOCODER_BLOCK_REASON, type MembershipMapPayload } from "@idbrf/shared";

const sample = [
  { id: 17, active: 186, pending: 42, inactive: 107 },
  { id: 21, active: 84, pending: 26, inactive: 43 },
  { id: 15, active: 51, pending: 13, inactive: 36 },
  { id: 20, active: 29, pending: 7, inactive: 19 },
  { id: 8, active: 18, pending: 4, inactive: 16 },
  { id: 12, active: 14, pending: 5, inactive: 12 },
] as const;

function point(id: number) {
  const row = DF_MEMBERSHIP_REGIONS.find(region => region[0] === id);
  if (!row) throw new Error("Região oficial ausente na fixture do mapa.");
  return { id: row[0], name: row[1], latitude: row[2], longitude: row[3] };
}

function group(field: "active" | "pending" | "inactive", pending: number) {
  const regions = sample.map(item => ({ ...point(item.id), count: item[field] }));
  const located = regions.reduce((total, region) => total + region.count, 0);
  return { regions, pending, grouped: 0, located, unlocated: pending };
}

/** Números fictícios sobre centros oficiais de região. Não representa o cadastro. */
export const demoMembershipMap: MembershipMapPayload = {
  ACTIVE: group("active", 18),
  PENDING_ADMISSION: group("pending", 3),
  INACTIVE: group("inactive", 17),
  geocoding: {
    adapter: "local-synthetic",
    externalProvider: "blocked",
    externalBlockReason: EXTERNAL_GEOCODER_BLOCK_REASON,
    syntheticLocated: 2,
    syntheticUnlocated: 1,
    realAddressesHeld: 0,
    errors: 0,
    syntheticPoints: [
      { latitude: -15.8951, longitude: -48.0061, precision: "synthetic-address", regionId: 17 },
      { latitude: -15.921, longitude: -48.0262, precision: "synthetic-address", regionId: 21 },
    ],
  },
};
