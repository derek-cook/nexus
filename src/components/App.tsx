import { useRef, useState } from "react";
import { Viewer, PolylineGraphics, Entity, Cesium3DTileset } from "resium";
import { useSearch } from "@tanstack/react-router";
import * as Cesium from "cesium";
import { AircraftLayer } from "./AircraftLayer";
import { CameraConfig } from "./CameraConfig";
import { CameraPositionWidget } from "./CameraPositionWidget";
import { CameraUrlSync } from "./CameraUrlSync";
import { AircraftGeocoderController } from "./AircraftGeocoderController";
import { GlobeVisibility } from "./GlobeVisibility";
import { SceneModeMorph } from "./SceneModeMorph";
import { AircraftGeocoderService } from "../lib/aircraftGeocoder";
import { fromSceneModeParam, LAX_RECT_OUTLINE } from "../lib/cameraView";
import { IonResource } from "cesium";

// const tilesetGooglePhotoRealistic = IonResource.fromAssetId(2275207);

export function App() {
  const search = useSearch({ from: "/" });
  const cesiumViewerRef = useRef<Cesium.Viewer | undefined>(undefined);
  const [aircraftGeocoder] = useState(
    () => new AircraftGeocoderService(() => cesiumViewerRef.current)
  );
  const [geocoderServices] = useState<Cesium.GeocoderService[]>(() => [
    aircraftGeocoder,
  ]);

  // Keep these instances stable because Viewer treats them as read-only props.
  // Selecting World Terrain here makes it active as soon as Viewer is created
  // while preserving the terrain choices in the base-layer picker.
  const [terrainPicker] = useState(() => {
    const ellipsoid = new Cesium.ProviderViewModel({
      name: "WGS84 Ellipsoid",
      iconUrl: Cesium.buildModuleUrl(
        "Widgets/Images/TerrainProviders/Ellipsoid.png"
      ),
      tooltip: "WGS84 standard ellipsoid, also known as EPSG:4326",
      category: "Cesium ion",
      creationFunction: () => new Cesium.EllipsoidTerrainProvider(),
    });
    const worldTerrain = new Cesium.ProviderViewModel({
      name: "Cesium World Terrain",
      iconUrl: Cesium.buildModuleUrl(
        "Widgets/Images/TerrainProviders/CesiumWorldTerrain.png"
      ),
      tooltip:
        "High-resolution global terrain hosted by Cesium ion",
      category: "Cesium ion",
      creationFunction: () =>
        Cesium.createWorldTerrainAsync({
          requestWaterMask: true,
          requestVertexNormals: true,
        }),
    });

    return {
      terrainProviderViewModels: [ellipsoid, worldTerrain],
      selectedTerrainProviderViewModel: worldTerrain,
    };
  });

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
        geocoder={geocoderServices}
        sceneMode={initialSceneMode}
        terrainProviderViewModels={terrainPicker.terrainProviderViewModels}
        selectedTerrainProviderViewModel={
          terrainPicker.selectedTerrainProviderViewModel
        }
      >
        {/* <Cesium3DTileset url={tilesetGooglePhotoRealistic} />
        <GlobeVisibility /> */}
        <AircraftLayer />
        <AircraftGeocoderController
          service={aircraftGeocoder}
          viewerRef={cesiumViewerRef}
        />
        <CameraConfig />
        <SceneModeMorph />
        <CameraUrlSync />
        <CameraPositionWidget />
      </Viewer>
    </div>
  );
}

export default App;
