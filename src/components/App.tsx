import { useState } from "react";
import { Viewer, RectangleGraphics, Entity } from "resium";
import { useSearch } from "@tanstack/react-router";
import * as Cesium from "cesium";
import { AircraftLayer } from "./AircraftLayer";
import { CameraConfig } from "./CameraConfig";
import { CameraPositionWidget } from "./CameraPositionWidget";
import { CameraUrlSync } from "./CameraUrlSync";
import { SceneModeMorph } from "./SceneModeMorph";
import { fromSceneModeParam, LAX_RECT } from "../lib/cameraView";

export function App() {
  const search = useSearch({ from: "/" });

  // Seeded once and never changed: sceneMode is a Resium read-only prop, so a
  // new value would destroy and recreate the whole Viewer. Later mode changes
  // arrive as morphs from the SceneModePicker, not through this prop.
  const [initialSceneMode] = useState(
    () => fromSceneModeParam(search.mode) ?? Cesium.SceneMode.SCENE2D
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
        <Entity>
          <RectangleGraphics
            coordinates={LAX_RECT}
            material={Cesium.Color.TRANSPARENT}
            outline
            outlineColor={Cesium.Color.WHITE}
            outlineWidth={3}
            height={1}
            heightReference={Cesium.HeightReference.CLAMP_TO_GROUND}
          />
        </Entity>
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
