import { useState } from "react";
import { Viewer, PolylineGraphics, Entity, Cesium3DTileset } from "resium";
import { useSearch } from "@tanstack/react-router";
import * as Cesium from "cesium";
import { AircraftLayer } from "./AircraftLayer";
import { CameraConfig } from "./CameraConfig";
import { CameraPositionWidget } from "./CameraPositionWidget";
import { CameraUrlSync } from "./CameraUrlSync";
import { GlobeVisibility } from "./GlobeVisibility";
import { SceneModeMorph } from "./SceneModeMorph";
import { fromSceneModeParam, LAX_RECT_OUTLINE } from "../lib/cameraView";
import { IonResource } from "cesium";

// const tilesetGooglePhotoRealistic = IonResource.fromAssetId(2275207);

export function App() {
  const search = useSearch({ from: "/" });

  // Seeded once and never changed: sceneMode is a Resium read-only prop, so a
  // new value would destroy and recreate the whole Viewer. Later mode changes
  // arrive as morphs from the SceneModePicker, not through this prop.
  const [initialSceneMode] = useState(
    () => fromSceneModeParam(search.mode) ?? Cesium.SceneMode.SCENE3D
  );

  return (
    <div className="relative h-screen w-screen overflow-hidden">
      <Viewer
        full
        animation={false} // play/rewind/speed controls
        shouldAnimate={true} // 60fps animation callbacks
        timeline={false}
        sceneMode={initialSceneMode}
      >
        {/* <Cesium3DTileset url={tilesetGooglePhotoRealistic} />
        <GlobeVisibility /> */}
        <AircraftLayer />
        <CameraConfig />
        <SceneModeMorph />
        <CameraUrlSync />
        <CameraPositionWidget />
      </Viewer>
    </div>
  );
}

export default App;
