// Shared by client and server. Pure logic.

export interface RegionCenter {
  lat: number;
  lon: number;
}

export interface RegionCircle {
  lat: number;
  lon: number;
  radiusNm: number;
}

export interface NormalizedRegion {
  key: string;
  circle: RegionCircle;
}

export type RegionRequest = RegionCircle;

const ADSBLOL_MAX_RADIUS_NM = 250;

export const DEFAULT_REGION_RADIUS_NM = 100;

const REGION_PARAM_PRECISION = 5;

export function parseRegionParam(value: unknown): RegionCenter | null {
  if (typeof value !== "string") return null;
  const parts = value.split(",");
  if (parts.length !== 2) return null;

  const lat = Number(parts[0]);
  const lon = Number(parts[1]);
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lon) ||
    lat < -90 ||
    lat > 90 ||
    lon < -180 ||
    lon > 180
  ) {
    return null;
  }
  return { lat, lon };
}

export function formatRegionParam(center: RegionCenter): string {
  const normalized = exactCenter(center).circle;
  const lat = Number(normalized.lat.toFixed(REGION_PARAM_PRECISION));
  const lon = Number(normalized.lon.toFixed(REGION_PARAM_PRECISION));
  return `${lat},${lon}`;
}

// Keeps an explicitly chosen center intact while applying radius and coordinate
// bounds. Search-driven centers are stable until the next location result.
export function exactCenter(
  center: RegionCenter,
  radiusNm: number = DEFAULT_REGION_RADIUS_NM
): NormalizedRegion {
  const radius = Math.min(ADSBLOL_MAX_RADIUS_NM, Math.max(1, radiusNm));
  const lat = Math.min(90, Math.max(-90, center.lat));
  const lon = Math.min(180, Math.max(-180, center.lon));
  const key = `exact:${lat.toFixed(4)}:${lon.toFixed(4)}:${radius}`;
  return {
    key,
    circle: { lat, lon, radiusNm: radius },
  };
}
