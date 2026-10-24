import { useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import type { AircraftState } from "../types/aircraft";
import { aircraftInterpolation } from "../lib/aircraftInterpolation";
import { getTrackAircraft } from "../server/aircraft-fns";

// Deliberately slower than the server's 5 s track cache. Polling faster only
// spends adsb.lol's rate budget on repeats; interpolation covers the gap.
const TRACK_POLL_MS = 10_000;
// Once an aircraft has been found, tolerate short ADS-B coverage gaps instead
// of making a shareable URL flicker between tracked and untracked states.
const TRACK_MISSING_GRACE_MS = 60_000;

interface Options {
  onUpdate?: (fix: AircraftState, timestamp: number) => void;
  onNotFound?: (icao24: string) => void;
}

// Poll a single aircraft at high cadence and push each fix into the
// interpolation service. The tracked entity reads interpolated positions via
// CallbackPositionProperty at 60 fps, so we don't need to imperatively touch
// the entity here — refreshing the baseline is enough.
export function useTrackedAircraft(
  icao24: string | null,
  { onUpdate, onNotFound }: Options = {}
) {
  const icao = icao24?.toLowerCase() ?? null;

  const onUpdateRef = useRef(onUpdate);
  const onNotFoundRef = useRef(onNotFound);
  useEffect(() => {
    onUpdateRef.current = onUpdate;
    onNotFoundRef.current = onNotFound;
  }, [onNotFound, onUpdate]);

  const query = useQuery({
    queryKey: ["aircraft", "track", icao],
    enabled: icao !== null,
    queryFn: () => getTrackAircraft({ data: icao! }),
    refetchInterval: TRACK_POLL_MS,
  });

  const payload = query.data;
  const lastAppliedRef = useRef<string | null>(null);
  const lastFoundRef = useRef<{ icao24: string; at: number } | null>(null);
  useEffect(() => {
    if (!payload || !icao) return;
    const resultKey = `${icao}:${payload.timestamp}`;
    if (lastAppliedRef.current === resultKey) return;
    lastAppliedRef.current = resultKey;

    // A successful empty response is a definitive current-data result, unlike
    // a query error caused by throttling or an unavailable upstream service.
    // A previously found aircraft gets a short grace period because ADS-B
    // coverage can have brief gaps even while a flight is still active.
    if (!payload.aircraft) {
      const lastFound = lastFoundRef.current;
      if (
        lastFound?.icao24 === icao &&
        Date.now() - lastFound.at < TRACK_MISSING_GRACE_MS
      ) {
        return;
      }
      onNotFoundRef.current?.(icao);
      return;
    }

    lastFoundRef.current = { icao24: icao, at: Date.now() };
    const fix = payload.aircraft as AircraftState;
    aircraftInterpolation.updateFromFix([fix], payload.timestamp, {
      removeMissing: false,
    });
    onUpdateRef.current?.(fix, payload.timestamp);
  }, [icao, payload]);

  return {
    lastUpdate: payload?.timestamp ?? null,
    isSubscribed: icao !== null && !query.isError,
  };
}
