import { useCallback } from "react";
import { useCesium } from "resium";
import type { RegionCenter } from "../region-key";
import type { AircraftState } from "../types/aircraft";
import { useAircraftScene } from "./useAircraftScene";
import { useRegionalAircraft } from "./useRegionalAircraft";
import { useTrackedAircraft } from "./useTrackedAircraft";
import { useViewportBounds } from "./useViewportBounds";

// Regional polls are additive, so entity removal is time-based. The tracked
// aircraft is exempt from this sweep.
const STALE_ENTITY_MS = 60_000;

// Set to false to disable aircraft-to-ground perspective lines and all of
// their collection creation and update work.
const ENABLE_GROUND_TETHERS = true;

// Set to false to disable speed-scaled 3D heading vectors.
const ENABLE_HEADING_VECTORS = true;

// Subscribe directly to a known-flying aircraft for manual validation. Set to
// an empty string for normal regional + selected-aircraft behavior.
const VALIDATE_TRACK_ICAO: string = "";

interface UseAircraftEntitiesOptions {
  fixedRegionCenter?: RegionCenter;
  snapRegionToGrid?: boolean;
}

// Coordinates data subscriptions with the imperative Cesium aircraft scene.
// Aircraft batches stay outside React state and mutate stable Cesium objects.
export function useAircraftEntities({
  fixedRegionCenter,
  snapRegionToGrid = true,
}: UseAircraftEntitiesOptions = {}) {
  const { viewer } = useCesium();
  const viewport = useViewportBounds(viewer);
  const center = fixedRegionCenter ?? viewport.center;
  const regionalEnabled =
    fixedRegionCenter !== undefined || viewport.regionalEnabled;

  const aircraftScene = useAircraftScene(viewer, {
    groundTethers: ENABLE_GROUND_TETHERS,
    headingVectors: ENABLE_HEADING_VECTORS,
    staleEntityMs: STALE_ENTITY_MS,
  });

  const onRegionalBatch = useCallback(
    (fixes: AircraftState[]) => aircraftScene.applyBatch(fixes, "regional"),
    [aircraftScene.applyBatch]
  );
  const regional = useRegionalAircraft(center, regionalEnabled, {
    onBatch: onRegionalBatch,
    preserveIcao24: aircraftScene.trackedIcao,
    snapToGrid: snapRegionToGrid,
  });

  const onTrackUpdate = useCallback(
    (fix: AircraftState) => {
      aircraftScene.applyBatch([fix], "track");
      if (
        viewer &&
        VALIDATE_TRACK_ICAO &&
        fix.icao24.toLowerCase() === VALIDATE_TRACK_ICAO.toLowerCase() &&
        !viewer.trackedEntity
      ) {
        const entity = aircraftScene.getEntity(fix.icao24);
        if (entity) viewer.trackedEntity = entity;
      }
    },
    [aircraftScene.applyBatch, aircraftScene.getEntity, viewer]
  );
  const validateIcao = VALIDATE_TRACK_ICAO || null;
  const tracked = useTrackedAircraft(
    aircraftScene.trackedIcao ?? validateIcao,
    { onUpdate: onTrackUpdate }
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
