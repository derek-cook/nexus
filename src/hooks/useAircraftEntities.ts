import { useCallback, useEffect, useRef } from "react";
import { useCesium } from "resium";
import type { RegionCenter } from "../region-key";
import type { AircraftState } from "../types/aircraft";
import { useAircraftScene } from "./useAircraftScene";
import { useRegionalAircraft } from "./useRegionalAircraft";
import { useTrackedAircraft } from "./useTrackedAircraft";

// Regional polls are additive, so entity removal is time-based. The tracked
// aircraft is exempt from this sweep.
const STALE_ENTITY_MS = 60_000;

// Set to false to disable aircraft-to-ground perspective lines and all of
// their collection creation and update work.
const ENABLE_GROUND_TETHERS = true;

// Set to false to disable speed-scaled 3D heading vectors.
const ENABLE_HEADING_VECTORS = true;

interface UseAircraftEntitiesOptions {
  regionCenter: RegionCenter | null;
  requestedTrackedIcao?: string | null;
  onTrackedAircraftChange?: (icao24: string | null) => void;
}

// Coordinates data subscriptions with the imperative Cesium aircraft scene.
// Aircraft batches stay outside React state and mutate stable Cesium objects.
export function useAircraftEntities({
  regionCenter,
  requestedTrackedIcao = null,
  onTrackedAircraftChange,
}: UseAircraftEntitiesOptions) {
  const { viewer } = useCesium();

  const aircraftScene = useAircraftScene(viewer, {
    groundTethers: ENABLE_GROUND_TETHERS,
    headingVectors: ENABLE_HEADING_VECTORS,
    onTrackedAircraftChange,
    staleEntityMs: STALE_ENTITY_MS,
  });

  const previousRequestedIcaoRef = useRef(requestedTrackedIcao);
  useEffect(() => {
    if (!viewer || previousRequestedIcaoRef.current === requestedTrackedIcao) {
      return;
    }
    previousRequestedIcaoRef.current = requestedTrackedIcao;
    if (!requestedTrackedIcao && viewer.trackedEntity) {
      viewer.trackedEntity = undefined;
    }
  }, [requestedTrackedIcao, viewer]);

  const onRegionalBatch = useCallback(
    (fixes: AircraftState[]) => {
      aircraftScene.applyBatch(fixes, "regional");
      if (!viewer || !requestedTrackedIcao) return;
      const requested = requestedTrackedIcao.toLowerCase();
      if (!fixes.some((fix) => fix.icao24.toLowerCase() === requested)) return;
      const entity = aircraftScene.getEntity(requested);
      if (entity && viewer.trackedEntity !== entity) {
        viewer.selectedEntity = entity;
        viewer.trackedEntity = entity;
      }
    },
    [
      aircraftScene.applyBatch,
      aircraftScene.getEntity,
      requestedTrackedIcao,
      viewer,
    ]
  );
  const regional = useRegionalAircraft(regionCenter, {
    onBatch: onRegionalBatch,
    preserveIcao24: aircraftScene.trackedIcao,
  });

  const onTrackUpdate = useCallback(
    (fix: AircraftState) => {
      aircraftScene.applyBatch([fix], "track");
      if (
        viewer &&
        requestedTrackedIcao &&
        fix.icao24.toLowerCase() === requestedTrackedIcao.toLowerCase()
      ) {
        const entity = aircraftScene.getEntity(fix.icao24);
        if (entity && viewer.trackedEntity !== entity) {
          viewer.selectedEntity = entity;
          viewer.trackedEntity = entity;
        }
      }
    },
    [
      aircraftScene.applyBatch,
      aircraftScene.getEntity,
      requestedTrackedIcao,
      viewer,
    ]
  );

  const onTrackNotFound = useCallback(
    (icao24: string) => {
      // Ignore a late empty response after the user has requested a different
      // aircraft. If the regional feed already supplied this aircraft, keep
      // tracking that live entity despite the per-ICAO lookup being empty.
      if (
        !requestedTrackedIcao ||
        requestedTrackedIcao.toLowerCase() !== icao24.toLowerCase()
      ) {
        return;
      }
      const entity = aircraftScene.getEntity(icao24);
      if (viewer && entity) {
        if (viewer.trackedEntity !== entity) {
          viewer.selectedEntity = entity;
          viewer.trackedEntity = entity;
        }
        return;
      }
      onTrackedAircraftChange?.(null);
    },
    [
      aircraftScene.getEntity,
      onTrackedAircraftChange,
      requestedTrackedIcao,
      viewer,
    ]
  );
  const tracked = useTrackedAircraft(
    requestedTrackedIcao ?? aircraftScene.trackedIcao,
    { onNotFound: onTrackNotFound, onUpdate: onTrackUpdate }
  );

  return {
    sceneMode: aircraftScene.sceneMode,
    trackedIcao: aircraftScene.trackedIcao,
    selectedIcao: aircraftScene.selectedIcao,
    regionalAircraft: regional.aircraft,
    activeRegionCircle: regional.activeCircle,
    status: regional.status,
    isSubscribed: regional.isActive,
    lastUpdate: Math.max(regional.lastUpdate ?? 0, tracked.lastUpdate ?? 0),
  };
}
