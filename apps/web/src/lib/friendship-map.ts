import { administrativeRegionPoint, locateAdministrativeRegion } from "@idbrf/shared";

export type FriendshipRegion = { id: number; name: string; latitude: number; longitude: number };

export type FriendshipPlace = {
  id: string;
  name: string;
  address?: string | null;
  region?: FriendshipRegion | null;
};

export type FriendshipPin = {
  id: number;
  name: string;
  latitude: number;
  longitude: number;
  groups: string[];
};

/** Agrupa encontros autorizados no centro da região. Endereço não localizado não vira ponto. */
export function friendshipPins(groups: readonly FriendshipPlace[]) {
  const byRegion = new Map<number, FriendshipPin>();
  const unlocated: string[] = [];
  for (const group of groups) {
    const point = group.region ?? administrativeRegionPoint(locateAdministrativeRegion(group.address));
    if (!point) {
      unlocated.push(group.name);
      continue;
    }
    const current = byRegion.get(point.id) ?? { ...point, groups: [] };
    current.groups.push(group.name);
    byRegion.set(point.id, current);
  }
  return {
    pins: [...byRegion.values()].sort((left, right) => left.name.localeCompare(right.name, "pt-BR")),
    unlocated,
  };
}
