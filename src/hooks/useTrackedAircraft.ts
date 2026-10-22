import { useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import type { AircraftState } from "../types/aircraft";
import { aircraftInterpolation } from "../lib/aircraftInterpolation";
import { getTrackAircraft } from "../server/aircraft-fns";

// Matches TRACK_TTL_MS on the server. Polling faster than the server cache
// only spends adsb.lol's rate budget on repeats of the same payload; the
// interpolation service covers the gap between fixes.
const TRACK_POLL_MS = 10_000;

interface Options {
  onUpdate?: (fix: AircraftState, timestamp: number) => void;
}

// Poll a single aircraft at high cadence and push each fix into the
// interpolation service. The tracked entity reads interpolated positions via
// CallbackPositionProperty at 60 fps, so we don't need to imperatively touch
// the entity here — refreshing the baseline is enough.
export function useTrackedAircraft(
  icao24: string | null,
  { onUpdate }: Options = {}
) {
  const icao = icao24?.toLowerCase() ?? null;

  const onUpdateRef = useRef(onUpdate);
  useEffect(() => {
    onUpdateRef.current = onUpdate;
  }, [onUpdate]);

  const query = useQuery({
    queryKey: ["aircraft", "track", icao],
    enabled: icao !== null,
    queryFn: () => getTrackAircraft({ data: icao! }),
    refetchInterval: TRACK_POLL_MS,
  });

  const payload = query.data;
  const lastAppliedRef = useRef<number | null>(null);
  useEffect(() => {
    if (!payload?.aircraft || lastAppliedRef.current === payload.timestamp) {
      return;
    }
    lastAppliedRef.current = payload.timestamp;
    const fix = payload.aircraft as AircraftState;
    aircraftInterpolation.updateFromFix([fix], payload.timestamp, {
      removeMissing: false,
    });
    onUpdateRef.current?.(fix, payload.timestamp);
  }, [payload]);

  return {
    lastUpdate: payload?.timestamp ?? null,
    isSubscribed: icao !== null && !query.isError,
  };
}
