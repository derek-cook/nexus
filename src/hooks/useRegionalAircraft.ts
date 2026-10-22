import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { AircraftFeedStatus, AircraftState } from "../types/aircraft";
import { aircraftInterpolation } from "../lib/aircraftInterpolation";
import { getRegionAircraft } from "../server/aircraft-fns";
import {
  exactCenter,
  snapCenter,
  type RegionCenter,
  type RegionSnap,
} from "../region-key";

const REGION_POLL_MS = 20_000;
const RESNAP_DEBOUNCE_MS = 500;

interface Options {
  onBatch?: (fixes: AircraftState[], timestamp: number) => void;
  preserveIcao24?: string | null;
  snapToGrid?: boolean;
}

// Poll the server for a regional circle and push fixes into the interpolation
// service (additive — never removes), then fire onBatch. Camera-driven regions
// snap to shared grid keys; named fixed regions can opt out while retaining a
// stable cache key.
export function useRegionalAircraft(
  center: RegionCenter | null,
  enabled: boolean,
  { onBatch, preserveIcao24 = null, snapToGrid = true }: Options = {}
) {
  const [snap, setSnap] = useState<RegionSnap | null>(null);

  const onBatchRef = useRef(onBatch);
  const preserveIcaoRef = useRef(preserveIcao24);
  useEffect(() => {
    onBatchRef.current = onBatch;
  }, [onBatch]);
  useEffect(() => {
    preserveIcaoRef.current = preserveIcao24;
  }, [preserveIcao24]);

  // Debounced re-snap when the camera settles on a new grid cell.
  useEffect(() => {
    if (!enabled || !center) {
      setSnap(null);
      return;
    }
    const timer = setTimeout(() => {
      const next = snapToGrid ? snapCenter(center) : exactCenter(center);
      setSnap((prev) => (prev?.key === next.key ? prev : next));
    }, RESNAP_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [center, enabled, snapToGrid]);

  const query = useQuery({
    queryKey: ["aircraft", "region", snap?.key],
    enabled: enabled && snap !== null,
    queryFn: () =>
      getRegionAircraft({
        data: { ...snap!.circle, snapToGrid },
      }),
    refetchInterval: REGION_POLL_MS,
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
    activeCircle: snap?.circle ?? null,
    currentKey: snap?.key ?? null,
    status,
    isActive: snap !== null && !query.isError,
  };
}
