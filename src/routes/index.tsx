import { createFileRoute } from "@tanstack/react-router";
import { App } from "@/components/App";
import { isSceneModeParam, type SceneModeParam } from "@/lib/cameraView";

/**
 * Camera view state, all optional. Written by CameraUrlSync on camera moveEnd
 * so a view is shareable and survives a reload; undefined fields are dropped
 * from the URL by the router.
 */
export interface CameraSearch {
  lon?: number;
  lat?: number;
  /** Camera height in metres. */
  h?: number;
  /** Heading in degrees clockwise from north. */
  hdg?: number;
  /** Pitch in degrees; -90 is straight down. */
  pitch?: number;
  mode?: SceneModeParam;
}

function numOrUndefined(value: unknown): number | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  const num = Number(value);
  return Number.isFinite(num) ? num : undefined;
}

export const Route = createFileRoute("/")({
  validateSearch: (search: Record<string, unknown>): CameraSearch => ({
    lon: numOrUndefined(search.lon),
    lat: numOrUndefined(search.lat),
    h: numOrUndefined(search.h),
    hdg: numOrUndefined(search.hdg),
    pitch: numOrUndefined(search.pitch),
    mode: isSceneModeParam(search.mode) ? search.mode : undefined,
  }),
  component: App,
});
