import { useEffect, type RefObject } from "react";
import { useCesium } from "resium";
import type * as Cesium from "cesium";
import type { AircraftGeocoderService } from "../lib/aircraftGeocoder";

interface Props {
  service: AircraftGeocoderService;
  viewerRef: RefObject<Cesium.Viewer | undefined>;
}

// Intercepts only aircraft results. Location results continue through Cesium's
// standard destination handler, which flies the camera to the geocoded place.
export function AircraftGeocoderController({ service, viewerRef }: Props) {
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
  }, [service, viewer, viewerRef]);

  return null;
}
