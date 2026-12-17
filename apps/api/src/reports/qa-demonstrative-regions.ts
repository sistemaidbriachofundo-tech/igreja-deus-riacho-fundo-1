import { DF_MEMBERSHIP_REGIONS } from "@idbrf/shared";

export const DEMONSTRATIVE_REGION_PREFIX = "Região demonstrativa sem casa, ";

export type RegionSeedPerson = {
  id: string;
  email: string | null;
  address: string | null;
};

export type RegionSeedUpdate = {
  id: string;
  address: string;
};

const OFFICIAL_NAMES = DF_MEMBERSHIP_REGIONS.map(([, name]) => name);

/**
 * Endereço só com a região administrativa, para pessoa sintética ainda sem endereço.
 * Não cria rua, número ou coordenada. Quem já tem endereço, inclusive outro texto sintético, fica como está.
 */
export function planDemonstrativeRegionAddresses(
  people: readonly RegionSeedPerson[],
  regions: readonly string[] = OFFICIAL_NAMES,
): RegionSeedUpdate[] {
  if (!regions.length) return [];
  return people.filter(person => person.email?.toLowerCase().endsWith("@example.test") && !person.address?.trim()).map((person, index) => ({
    id: person.id,
    address: `${DEMONSTRATIVE_REGION_PREFIX}${regions[index % regions.length]}`,
  }));
}
