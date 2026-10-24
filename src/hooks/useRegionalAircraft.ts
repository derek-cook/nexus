import { useEffect, useMemo, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import type { AircraftFeedStatus, AircraftState } from "../types/aircraft";
import { aircraftInterpolation } from "../lib/aircraftInterpolation";
import { getRegionAircraft } from "../server/aircraft-fns";
import { exactCenter, type RegionCenter } from "../region-key";

const REGION_POLL_INTERVAL_MS = 20_000;

interface Options {
  onBatch?: (fixes: AircraftState[], timestamp: number) => void;
  preserveIcao24?: string | null;
}

// Poll the server for a regional circle and push fixes into the interpolation
// service (additive — never removes), then fire onBatch. Region centers come
// only from an explicit geocoder result or a fixed named view.
export function useRegionalAircraft(
  center: RegionCenter | null,
  { onBatch, preserveIcao24 = null }: Options = {}
) {
  const region = useMemo(
    () => (center ? exactCenter(center) : null),
    [center?.lat, center?.lon]
  );

  const onBatchRef = useRef(onBatch);
  const preserveIcaoRef = useRef(preserveIcao24);
  useEffect(() => {
    onBatchRef.current = onBatch;
  }, [onBatch]);
  useEffect(() => {
    preserveIcaoRef.current = preserveIcao24;
  }, [preserveIcao24]);

  const query = useQuery({
    queryKey: ["aircraft", "region", region?.key],
    enabled: region !== null,
    queryFn: () =>
      getRegionAircraft({
        data: region!.circle,
      }),
    refetchInterval: REGION_POLL_INTERVAL_MS,
  });

  // Apply each fresh payload to the Cesium side effects exactly once.
  const payload = query.data;
  const lastAppliedRef = useRef<number | null>(null);
  useEffect(() => {
    if (!payload || lastAppliedRef.current === payload.timestamp) return;
    lastAppliedRef.current = payload.timestamp;
    aircraftInterpolation.updateFromFix(payload.aircraft, payload.timestamp, {
      removeMissing: false,
      preserveIcao24: preserveIcaoRef.current,
    });
    onBatchRef.current?.(payload.aircraft, payload.timestamp);
  }, [payload]);

  const status: AircraftFeedStatus = query.isError
    ? "disconnected"
    : payload
      ? "connected"
      : "connecting";

  return {
    aircraft: (payload?.aircraft ?? []) as AircraftState[],
    lastUpdate: payload?.timestamp ?? null,
    activeCircle: region?.circle ?? null,
    currentKey: region?.key ?? null,
    status,
    isActive: region !== null && !query.isError,
  };
}
