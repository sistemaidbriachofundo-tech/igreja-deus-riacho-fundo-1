import {
  DF_MEMBERSHIP_REGIONS, MEMBERSHIP_MAP_STATUSES, locateAdministrativeRegion,
  type MembershipMapResponse, type MembershipMapStatus,
} from "@idbrf/shared";

type MembershipRow = { status: string; person: { address: string | null } };

const MIN_REGION_COUNT = 5;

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
  for (const { status, person } of memberships) {
    const groupCounts = counts.get(status as MembershipMapStatus);
    if (!groupCounts) continue;
    const region = membershipRegionId(person.address);
    if (region === undefined) result[status as MembershipMapStatus].pending++;
    else groupCounts.set(region, (groupCounts.get(region) ?? 0) + 1);
  }
  for (const [status, groupCounts] of counts) {
    for (const [id, name, latitude, longitude] of DF_MEMBERSHIP_REGIONS) {
      const count = groupCounts.get(id) ?? 0;
      if (count >= MIN_REGION_COUNT) {
        result[status].regions.push({ id, name, latitude, longitude, count, precision: "administrative-region" });
      } else {
        result[status].grouped += count;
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
