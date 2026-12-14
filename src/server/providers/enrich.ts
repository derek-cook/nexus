import { getAircraftMeta, classifyByCategory } from "../aircraft-db";
import type { AircraftFix } from "./types";

// Mutates each fix in place: fills typecode + iconType from the local
// aircraft DB when available, otherwise falls back to ADS-B emitter category
// classification. Provider-agnostic.
export function enrichWithMetadata(
  fixes: AircraftFix[]
): AircraftFix[] {
  for (const fix of fixes) {
    const meta = getAircraftMeta(fix.icao24);
    if (meta) {
      fix.typecode = meta.typecode || fix.typecode || null;
      fix.iconType =
        meta.iconType !== "unknown"
          ? meta.iconType
          : classifyByCategory(fix.category);
    } else {
      fix.iconType = classifyByCategory(fix.category);
    }
  }
  return fixes;
}
