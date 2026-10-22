import { useState } from "react";
import { useSearch } from "@tanstack/react-router";
import * as Cesium from "cesium";
import { CameraUrlSync } from "./CameraUrlSync";
import { FlightTrackerViewer } from "./FlightTrackerViewer";
import { fromSceneModeParam } from "../lib/cameraView";

export function App() {
  const search = useSearch({ from: "/" });

  // Seeded once and never changed: sceneMode is a Resium read-only prop, so a
  // new value would destroy and recreate the whole Viewer. Later mode changes
  // arrive as morphs from the SceneModePicker, not through this prop.
  const [initialSceneMode] = useState(
    () => fromSceneModeParam(search.mode) ?? Cesium.SceneMode.SCENE3D
  );

  return (
    <FlightTrackerViewer
      initialSceneMode={initialSceneMode}
      cameraController={<CameraUrlSync />}
    />
  );
}

export default App;
