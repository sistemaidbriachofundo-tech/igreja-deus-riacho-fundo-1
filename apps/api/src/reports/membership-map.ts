import {
  DF_MEMBERSHIP_REGIONS, MEMBERSHIP_MAP_STATUSES, locateAdministrativeRegion,
  type MembershipMapResponse, type MembershipMapResident, type MembershipMapStatus,
} from "@idbrf/shared";

type MembershipRow = {
  status: string;
  person: { id?: string; displayName?: string; address: string | null };
};

export function membershipRegionId(address: string | null): number | undefined {
  return locateAdministrativeRegion(address);
}

export function buildMembershipMap(memberships: readonly MembershipRow[]): MembershipMapResponse {
  const result: MembershipMapResponse = {
    ACTIVE: { regions: [], pending: 0, grouped: 0, located: 0, unlocated: 0 },
    INACTIVE: { regions: [], pending: 0, grouped: 0, located: 0, unlocated: 0 },
    PENDING_ADMISSION: { regions: [], pending: 0, grouped: 0, located: 0, unlocated: 0 },
  };
  const counts = new Map(MEMBERSHIP_MAP_STATUSES.map(status => [status, new Map<number, number>()]));
  const residents = new Map(MEMBERSHIP_MAP_STATUSES.map(status => [status, new Map<number, MembershipMapResident[]>()]));
  for (const { status, person } of memberships) {
    const groupCounts = counts.get(status as MembershipMapStatus);
    const groupResidents = residents.get(status as MembershipMapStatus);
    if (!groupCounts || !groupResidents) continue;
    const region = membershipRegionId(person.address);
    if (region === undefined) result[status as MembershipMapStatus].pending++;
    else {
      groupCounts.set(region, (groupCounts.get(region) ?? 0) + 1);
      if (person.id && person.displayName) {
        const list = groupResidents.get(region) ?? [];
        list.push({ personId: person.id, displayName: person.displayName, address: person.address });
        groupResidents.set(region, list);
      }
    }
  }
  for (const [status, groupCounts] of counts) {
    const groupResidents = residents.get(status) ?? new Map<number, MembershipMapResident[]>();
    for (const [id, name, latitude, longitude] of DF_MEMBERSHIP_REGIONS) {
      const count = groupCounts.get(id) ?? 0;
      if (count > 0) {
        const people = (groupResidents.get(id) ?? []).slice().sort((a, b) => a.displayName.localeCompare(b.displayName, "pt-BR"));
        result[status].regions.push({
          id, name, latitude, longitude, count, precision: "administrative-region",
          ...(people.length ? { residents: people } : {}),
        });
      }
    }
    result[status].regions.sort((a, b) => b.count - a.count);
    const plotted = result[status].regions.reduce((total, region) => total + region.count, 0);
    result[status].located = plotted + result[status].grouped;
    result[status].unlocated = result[status].pending;
    result[status].individualCoordinates = 0;
  }
  return result;
}
