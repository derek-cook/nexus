import { useCallback, useEffect, useRef, useState } from "react";
import * as Cesium from "cesium";
import {
  AircraftScene,
  type AircraftBatchSource,
} from "../aircraft/scene/AircraftScene";
import type { AircraftState } from "../types/aircraft";

interface UseAircraftSceneOptions {
  groundTethers: boolean;
  headingVectors: boolean;
  onTrackedAircraftChange?: (icao24: string | null) => void;
  staleEntityMs: number;
}

function aircraftIcao(entity: Cesium.Entity | undefined): string | null {
  return typeof entity?.id === "string" && entity.id.startsWith("aircraft-")
    ? entity.id.slice("aircraft-".length)
    : null;
}

// React-facing adapter for the imperative aircraft scene. Bulk aircraft data
// never enters React state; only values consumed by other hooks or UI are
// mirrored here.
export function useAircraftScene(
  viewer: Cesium.Viewer | undefined,
  {
    groundTethers,
    headingVectors,
    onTrackedAircraftChange,
    staleEntityMs,
  }: UseAircraftSceneOptions
) {
  const aircraftSceneRef = useRef<AircraftScene | null>(null);
  const onTrackedAircraftChangeRef = useRef(onTrackedAircraftChange);
  const [sceneMode, setSceneMode] = useState(Cesium.SceneMode.SCENE2D);
  const [trackedIcao, setTrackedIcao] = useState<string | null>(null);
  const [selectedIcao, setSelectedIcao] = useState<string | null>(null);

  useEffect(() => {
    onTrackedAircraftChangeRef.current = onTrackedAircraftChange;
  }, [onTrackedAircraftChange]);

  useEffect(() => {
    if (!viewer) return;
    const aircraftScene = new AircraftScene(viewer, {
      groundTethers,
      headingVectors,
      staleEntityMs,
    });
    aircraftSceneRef.current = aircraftScene;

    let terrainRequest = 0;
    let active = true;

    const syncTracked = (notifyUrl: boolean) => {
      const icao24 = aircraftIcao(viewer.trackedEntity);
      aircraftScene.setTrackedAircraft(icao24);
      setTrackedIcao(icao24);
      if (notifyUrl) onTrackedAircraftChangeRef.current?.(icao24);
    };
    const handleTrackedEntityChanged = () => syncTracked(true);
    const syncSelected = () => {
      setSelectedIcao(aircraftIcao(viewer.selectedEntity));
    };
    const syncSceneMode = () => {
      const mode = viewer.scene.mode;
      aircraftScene.setSceneMode(mode);
      setSceneMode(mode);

      // Avoid Cesium's terrain triangulation crash while morphing into 2D.
      // A request generation prevents a slow 3D terrain request from winning
      // after the viewer has already returned to 2D.
      const request = ++terrainRequest;
      if (mode === Cesium.SceneMode.SCENE2D) {
        viewer.terrainProvider = new Cesium.EllipsoidTerrainProvider();
      } else {
        void Cesium.createWorldTerrainAsync().then((terrainProvider) => {
          if (
            active &&
            request === terrainRequest &&
            viewer.scene.mode !== Cesium.SceneMode.SCENE2D
          ) {
            viewer.terrainProvider = terrainProvider;
          }
        });
      }
    };

    aircraftScene.setSceneMode(viewer.scene.mode);
    setSceneMode(viewer.scene.mode);
    syncTracked(false);
    syncSelected();
    viewer.trackedEntityChanged.addEventListener(handleTrackedEntityChanged);
    viewer.selectedEntityChanged.addEventListener(syncSelected);
    viewer.scene.morphComplete.addEventListener(syncSceneMode);

    return () => {
      active = false;
      terrainRequest += 1;
      viewer.trackedEntityChanged.removeEventListener(
        handleTrackedEntityChanged
      );
      viewer.selectedEntityChanged.removeEventListener(syncSelected);
      viewer.scene.morphComplete.removeEventListener(syncSceneMode);
      aircraftScene.destroy();
      if (aircraftSceneRef.current === aircraftScene) {
        aircraftSceneRef.current = null;
      }
    };
  }, [groundTethers, headingVectors, staleEntityMs, viewer]);

  const applyBatch = useCallback(
    (fixes: AircraftState[], source: AircraftBatchSource) => {
      aircraftSceneRef.current?.applyBatch(fixes, source);
    },
    []
  );

  const getEntity = useCallback((icao24: string) => {
    return aircraftSceneRef.current?.getEntity(icao24);
  }, []);

  return {
    sceneMode,
    trackedIcao,
    selectedIcao,
    applyBatch,
    getEntity,
  };
}
