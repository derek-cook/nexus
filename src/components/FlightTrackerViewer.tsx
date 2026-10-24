import { useRef, useState, type ReactNode } from "react";
import { Viewer } from "resium";
import * as Cesium from "cesium";
import { AircraftLayer } from "./AircraftLayer";
import { AircraftGeocoderController } from "./AircraftGeocoderController";
import { CameraConfig } from "./CameraConfig";
import { CameraPositionWidget } from "./CameraPositionWidget";
import { SceneModeMorph } from "./SceneModeMorph";
import { AircraftGeocoderService } from "../lib/aircraftGeocoder";
import type { RegionCenter } from "../region-key";

interface FlightTrackerViewerProps {
  initialSceneMode: Cesium.SceneMode;
  cameraController: ReactNode;
  regionCenter: RegionCenter;
  onRegionCenterChange?: (center: RegionCenter) => void;
  requestedTrackedIcao?: string | null;
  onTrackedAircraftChange?: (icao24: string | null) => void;
  showSidebar?: boolean;
  showCameraPosition?: boolean;
}

export function FlightTrackerViewer({
  initialSceneMode,
  cameraController,
  regionCenter,
  onRegionCenterChange,
  requestedTrackedIcao = null,
  onTrackedAircraftChange,
  showSidebar = true,
  showCameraPosition = true,
}: FlightTrackerViewerProps) {
  const cesiumViewerRef = useRef<Cesium.Viewer | undefined>(undefined);
  const [aircraftGeocoder] = useState(
    () => new AircraftGeocoderService(() => cesiumViewerRef.current)
  );
  const [geocoderServices] = useState<Cesium.GeocoderService[]>(() => [
    aircraftGeocoder,
  ]);

  // Viewer treats these as read-only props, so keep their identities stable.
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
      tooltip: "High-resolution global terrain hosted by Cesium ion",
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

  return (
    <div className="relative h-screen w-screen overflow-hidden">
      <Viewer
        full
        animation={false}
        shouldAnimate={true}
        timeline={false}
        geocoder={geocoderServices}
        sceneMode={initialSceneMode}
        terrainProviderViewModels={terrainPicker.terrainProviderViewModels}
        selectedTerrainProviderViewModel={
          terrainPicker.selectedTerrainProviderViewModel
        }
      >
        <AircraftLayer
          showSidebar={showSidebar}
          regionCenter={regionCenter}
          requestedTrackedIcao={requestedTrackedIcao}
          onTrackedAircraftChange={onTrackedAircraftChange}
        />
        <AircraftGeocoderController
          service={aircraftGeocoder}
          viewerRef={cesiumViewerRef}
          onLocationFound={onRegionCenterChange}
        />
        <CameraConfig />
        <SceneModeMorph />
        {cameraController}
        {showCameraPosition && <CameraPositionWidget />}
      </Viewer>
    </div>
  );
}
