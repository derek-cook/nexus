import { useEffect, type RefObject } from "react";
import { useCesium } from "resium";
import * as Cesium from "cesium";
import type { AircraftGeocoderService } from "../lib/aircraftGeocoder";
import type { RegionCenter } from "../region-key";

interface Props {
  service: AircraftGeocoderService;
  viewerRef: RefObject<Cesium.Viewer | undefined>;
  onLocationFound?: (center: RegionCenter) => void;
}

function destinationCenter(
  destination: Cesium.Cartesian3 | Cesium.Rectangle,
  ellipsoid: Cesium.Ellipsoid
): RegionCenter | null {
  const cartographic =
    destination instanceof Cesium.Rectangle
      ? Cesium.Rectangle.center(destination)
      : Cesium.Cartographic.fromCartesian(destination, ellipsoid);
  if (!cartographic) return null;

  const lat = Cesium.Math.toDegrees(cartographic.latitude);
  const lon = Cesium.Math.toDegrees(cartographic.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  return { lat, lon };
}

// Intercepts only aircraft results. Location results continue through Cesium's
// standard destination handler, which flies the camera to the geocoded place.
export function AircraftGeocoderController({
  service,
  viewerRef,
  onLocationFound,
}: Props) {
  const { viewer } = useCesium();

  useEffect(() => {
    if (!viewer?.geocoder) return;

    viewerRef.current = viewer;

    const viewModel = viewer.geocoder.viewModel;
    const defaultDestinationFound = viewModel.destinationFound;
    const destinationFound: Cesium.Geocoder.DestinationFoundFunction = (
      geocoderViewModel,
      destination
    ) => {
      const icao24 = service.takeAircraftIcao(destination);
      if (!icao24) {
        const center = destinationCenter(
          destination,
          viewer.scene.globe.ellipsoid
        );
        if (center) onLocationFound?.(center);
        defaultDestinationFound(geocoderViewModel, destination);
        return;
      }

      const entity = viewer.entities.getById(`aircraft-${icao24}`);
      if (!entity) {
        defaultDestinationFound(geocoderViewModel, destination);
        return;
      }

      viewer.selectedEntity = entity;
      viewer.trackedEntity = entity;
    };

    viewModel.destinationFound = destinationFound;
    return () => {
      if (viewerRef.current === viewer) viewerRef.current = undefined;
      if (viewModel.destinationFound === destinationFound) {
        viewModel.destinationFound = defaultDestinationFound;
      }
    };
  }, [onLocationFound, service, viewer, viewerRef]);

  return null;
}
