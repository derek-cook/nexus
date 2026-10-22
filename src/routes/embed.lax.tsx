import { createFileRoute } from "@tanstack/react-router";
import * as Cesium from "cesium";
import { FlightTrackerViewer } from "@/components/FlightTrackerViewer";
import { LaxCameraInitializer } from "@/components/LaxCameraInitializer";
import { LAX_LAT, LAX_LON } from "@/lib/cameraView";

const LAX_CENTER = { lat: LAX_LAT, lon: LAX_LON };

export const Route = createFileRoute("/embed/lax")({
  head: () => ({
    meta: [{ title: "LAX Flight Tracker — Nexus" }],
  }),
  component: LaxEmbed,
});

function LaxEmbed() {
  return (
    <FlightTrackerViewer
      initialSceneMode={Cesium.SceneMode.SCENE3D}
      cameraController={<LaxCameraInitializer />}
      showSidebar={false}
      showCameraPosition={false}
      fixedRegionCenter={LAX_CENTER}
      snapRegionToGrid={false}
    />
  );
}
