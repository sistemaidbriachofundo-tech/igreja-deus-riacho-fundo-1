// Pontos representativos das RAs a partir dos limites oficiais do DF (Brasília Ambiental, 2025).
// https://onda.ibram.df.gov.br/server/rest/services/Territorio/Regioes_Administrativas_DF_2025/FeatureServer/0
export const DF_MEMBERSHIP_REGIONS = [
  [1, "Plano Piloto", -15.71447, -47.95858],
  [2, "Gama", -15.99975, -48.14095],
  [3, "Taguatinga", -15.80367, -48.07009],
  [4, "Brazlândia", -15.62628, -48.13499],
  [5, "Sobradinho", -15.63485, -47.78223],
  [6, "Planaltina", -15.67105, -47.53043],
  [7, "Paranoá", -15.91719, -47.55261],
  [8, "Núcleo Bandeirante", -15.87185, -47.96994],
  [9, "Ceilândia", -15.82801, -48.20140],
  [10, "Guará", -15.82915, -47.97327],
  [11, "Cruzeiro", -15.79172, -47.93747],
  [12, "Samambaia", -15.88915, -48.15272],
  [13, "Santa Maria", -16.01596, -47.95408],
  [14, "São Sebastião", -15.97423, -47.70047],
  [15, "Recanto das Emas", -15.92925, -48.13194],
  [16, "Lago Sul", -15.85350, -47.90122],
  [17, "Riacho Fundo I", -15.89463, -48.00568],
  [18, "Lago Norte", -15.72524, -47.84863],
  [19, "Candangolândia", -15.85614, -47.94607],
  [20, "Águas Claras", -15.83410, -48.02476],
  [21, "Riacho Fundo II", -15.92045, -48.02568],
  [22, "Sudoeste/Octogonal", -15.79583, -47.92673],
  [23, "Varjão", -15.70957, -47.87941],
  [24, "Park Way", -15.92721, -47.95299],
  [25, "SCIA", -15.77761, -47.99232],
  [26, "Sobradinho II", -15.59608, -47.92858],
  [27, "Jardim Botânico", -15.94498, -47.81759],
  [28, "Itapoã", -15.73942, -47.74415],
  [29, "SIA", -15.77543, -47.95555],
  [30, "Vicente Pires", -15.79163, -48.02627],
  [31, "Fercal", -15.54356, -47.88470],
  [32, "Sol Nascente e Pôr do Sol", -15.83216, -48.15389],
  [33, "Arniqueira", -15.86173, -48.01154],
  [34, "Arapoanga", -15.64693, -47.64138],
  [35, "Água Quente", -15.94420, -48.23307],
] as const;

export const MEMBERSHIP_MAP_STATUSES = ["ACTIVE", "INACTIVE", "PENDING_ADMISSION"] as const;
export type MembershipMapStatus = (typeof MEMBERSHIP_MAP_STATUSES)[number];

export type MembershipMapResident = {
  personId: string;
  displayName: string;
  address: string | null;
};

export type MembershipMapRegion = {
  id: number;
  name: string;
  latitude: number;
  longitude: number;
  count: number;
  /** Centro oficial da região. Não é coordenada de uma residência. */
  precision?: "administrative-region";
  /** Nome e endereço do cadastro, só para Secretaria, Pastor e Administração. */
  residents?: MembershipMapResident[];
};

export type MembershipMapGroup = {
  regions: MembershipMapRegion[];
  pending: number;
  grouped: number;
  /** Pessoas cujo endereço foi associado a uma região. Não é coordenada de casa. */
  located: number;
  /** Endereço ausente ou não localizado. Não gera marcador. */
  unlocated: number;
  /** Esta agregação não devolve coordenada de residência. */
  individualCoordinates?: number;
};

export type AdministrativeRegionPoint = {
  id: number;
  name: string;
  latitude: number;
  longitude: number;
};

const OTHER_UFS = /^(?:ac|al|am|ap|ba|ce|es|go|ma|mg|ms|mt|pa|pb|pe|pi|pr|rj|rn|ro|rr|rs|sc|se|sp|to)$/;

const normalizeAddress = (value: string) => value.normalize("NFD").replace(/\p{Diacritic}/gu, "")
  .toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

const regionByName = new Map<string, number>(DF_MEMBERSHIP_REGIONS.map(
  ([id, name]) => [normalizeAddress(name), id],
));
for (const [name, id] of [
  ["riacho fundo", 17], ["riacho fundo 1", 17], ["riacho fundo 2", 21],
  ["guara i", 10], ["guara ii", 10], ["guara 1", 10], ["guara 2", 10],
  ["areal", 20], ["sudoeste", 22], ["octogonal", 22],
  ["estrutural", 25], ["cidade estrutural", 25], ["setor complementar de industria e abastecimento", 25],
  ["sol nascente", 32], ["por do sol", 32], ["sobradinho 2", 26],
] as const) regionByName.set(name, id);

function uniqueRegion(ids: readonly number[]): number | undefined {
  const matches = new Set(ids);
  return matches.size === 1 ? matches.values().next().value : undefined;
}

/**
 * Associa o texto do endereço a uma região administrativa do DF.
 * Não devolve coordenada de casa. Endereço ambíguo, de outro estado ou só com nome de rua fica sem ponto.
 */
export function locateAdministrativeRegion(address: string | null | undefined): number | undefined {
  if (!address?.trim()) return undefined;
  const parts = address.split(/[,;/\r\n]+|\s+[–—-]\s+/).map(normalizeAddress).filter(Boolean);
  if (parts.some(part => OTHER_UFS.test(part))) return undefined;

  const fromParts = uniqueRegion(parts.flatMap(part => {
    const label = part.replace(/^(?:bairro|regiao administrativa)\s+/, "")
      .replace(/ (?:brasilia|df|distrito federal)(?: df)?$/, "");
    const id = regionByName.get(label);
    return id === undefined ? [] : [id];
  }));
  if (fromParts !== undefined || parts.length !== 1) return fromParts;

  let tail = parts[0];
  for (let step = 0; step < 3; step += 1) {
    const next = tail.replace(/ (?:brasilia|distrito federal|df)$/, "");
    if (next === tail) break;
    tail = next;
  }
  const matches = [...regionByName.entries()]
    .filter(([name]) => tail === name || tail.endsWith(` ${name}`))
    .sort((left, right) => right[0].length - left[0].length);
  if (matches.length === 0) return undefined;
  const longest = matches[0][0].length;
  return uniqueRegion(matches.filter(([name]) => name.length === longest).map(([, id]) => id));
}

/** Centro oficial da região. Nunca é o ponto de uma residência. */
export function administrativeRegionPoint(id: number | undefined): AdministrativeRegionPoint | null {
  const row = DF_MEMBERSHIP_REGIONS.find(region => region[0] === id);
  if (!row) return null;
  const [regionId, name, latitude, longitude] = row;
  return { id: regionId, name, latitude, longitude };
}

export type MembershipMapResponse = Record<MembershipMapStatus, MembershipMapGroup>;
