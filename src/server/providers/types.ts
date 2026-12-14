import type { AircraftFix } from "../../types/aircraft";
import type { RegionCircle } from "../../region-key";

// Bbox: lat/lon min/max corners
export interface FlightBounds {
  lamin: number;
  lamax: number;
  lomin: number;
  lomax: number;
}

export type { AircraftFix, RegionCircle };

export interface AircraftProvider {
  name: string;
  fetchCircle?(circle: RegionCircle): Promise<AircraftFix[]>;
  fetchByIcao?(icao24: string): Promise<AircraftFix | null>;
}

export type ProviderRole = "regional" | "tracking";

// Thrown when an upstream call failed or was never attempted (rate-limited,
// timed out, queue backed up). Distinct from an empty result so callers can
// keep serving stale data instead of caching a failure as "no aircraft".
export class UpstreamUnavailableError extends Error {
  // Plain fields, not parameter properties: node's type-stripping rejects
  // those, and this repo runs .ts directly.
  operation: string;
  reason: string;

  constructor(operation: string, reason: string) {
    super(`adsb.lol ${operation} unavailable: ${reason}`);
    this.name = "UpstreamUnavailableError";
    this.operation = operation;
    this.reason = reason;
  }
}
