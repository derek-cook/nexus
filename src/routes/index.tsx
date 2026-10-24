import { createFileRoute } from "@tanstack/react-router";
import { App } from "@/components/App";
import { isSceneModeParam, type SceneModeParam } from "@/lib/cameraView";
import { parseRegionParam } from "@/region-key";

/**
 * Shareable camera and aircraft-region state. Camera fields are written by
 * CameraUrlSync; region is written only by a successful location search.
 */
export interface AppSearch {
  lon?: number;
  lat?: number;
  /** Camera height in metres. */
  h?: number;
  /** Heading in degrees clockwise from north. */
  hdg?: number;
  /** Pitch in degrees; -90 is straight down. */
  pitch?: number;
  mode?: SceneModeParam;
  /** Regional aircraft center encoded as "latitude,longitude". */
  region?: string;
  /** Aircraft ICAO24 to select and track. */
  track?: string;
}

function numOrUndefined(value: unknown): number | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  const num = Number(value);
  return Number.isFinite(num) ? num : undefined;
}

export const Route = createFileRoute("/")({
  validateSearch: (search: Record<string, unknown>): AppSearch => ({
    lon: numOrUndefined(search.lon),
    lat: numOrUndefined(search.lat),
    h: numOrUndefined(search.h),
    hdg: numOrUndefined(search.hdg),
    pitch: numOrUndefined(search.pitch),
    mode: isSceneModeParam(search.mode) ? search.mode : undefined,
    region:
      typeof search.region === "string" && parseRegionParam(search.region)
        ? search.region
        : undefined,
    track:
      typeof search.track === "string" && /^[0-9a-f]{6}$/i.test(search.track)
        ? search.track.toLowerCase()
        : undefined,
  }),
  component: App,
});
