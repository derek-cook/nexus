import { useCallback, useEffect, useState } from "react";
import { useNavigate, useSearch } from "@tanstack/react-router";
import * as Cesium from "cesium";
import { CameraUrlSync } from "./CameraUrlSync";
import { FlightTrackerViewer } from "./FlightTrackerViewer";
import {
  fromSceneModeParam,
  LAX_LAT,
  LAX_LON,
} from "../lib/cameraView";
import {
  formatRegionParam,
  parseRegionParam,
  type RegionCenter,
} from "../region-key";

const LAX_REGION_CENTER: RegionCenter = { lat: LAX_LAT, lon: LAX_LON };

export function App() {
  const search = useSearch({ from: "/" });
  const navigate = useNavigate({ from: "/" });
  const regionCenter = parseRegionParam(search.region) ?? LAX_REGION_CENTER;

  // Seeded once and never changed: sceneMode is a Resium read-only prop, so a
  // new value would destroy and recreate the whole Viewer. Later mode changes
  // arrive as morphs from the SceneModePicker, not through this prop.
  const [initialSceneMode] = useState(
    () => fromSceneModeParam(search.mode) ?? Cesium.SceneMode.SCENE3D
  );

  useEffect(() => {
    if (search.region) return;
    navigate({
      search: (previous) => ({
        ...previous,
        region: formatRegionParam(LAX_REGION_CENTER),
      }),
      replace: true,
    });
  }, [navigate, search.region]);

  const handleRegionCenterChange = useCallback(
    (center: RegionCenter) => {
      navigate({
        search: (previous) => ({
          ...previous,
          region: formatRegionParam(center),
        }),
        replace: true,
      });
    },
    [navigate]
  );

  const handleTrackedAircraftChange = useCallback(
    (icao24: string | null) => {
      navigate({
        search: (previous) => ({
          ...previous,
          track: icao24 ?? undefined,
        }),
        replace: true,
      });
    },
    [navigate]
  );

  return (
    <FlightTrackerViewer
      initialSceneMode={initialSceneMode}
      cameraController={<CameraUrlSync />}
      regionCenter={regionCenter}
      onRegionCenterChange={handleRegionCenterChange}
      requestedTrackedIcao={search.track ?? null}
      onTrackedAircraftChange={handleTrackedAircraftChange}
    />
  );
}

export default App;
