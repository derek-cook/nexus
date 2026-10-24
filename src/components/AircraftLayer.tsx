import { useCallback } from "react";
import { useCesium } from "resium";
import { useAircraftEntities } from "../hooks/useAircraftEntities";
import { AircraftSidebar } from "./AircraftSidebar";
import { RegionIndicator } from "./RegionIndicator";
import type { RegionCenter } from "../region-key";

interface AircraftLayerProps {
  showSidebar?: boolean;
  regionCenter: RegionCenter | null;
  requestedTrackedIcao?: string | null;
  onTrackedAircraftChange?: (icao24: string | null) => void;
}

export function AircraftLayer({
  showSidebar = true,
  regionCenter,
  requestedTrackedIcao = null,
  onTrackedAircraftChange,
}: AircraftLayerProps) {
  const { viewer } = useCesium();
  const {
    selectedIcao,
    regionalAircraft,
    activeRegionCircle,
    status,
    lastUpdate,
    isSubscribed,
  } = useAircraftEntities({
    regionCenter,
    requestedTrackedIcao,
    onTrackedAircraftChange,
  });

  const handleSelect = useCallback(
    (icao24: string) => {
      if (!viewer) return;
      const entity = viewer.entities.getById(`aircraft-${icao24}`);
      if (entity) viewer.selectedEntity = entity;
    },
    [viewer]
  );

  return (
    <>
      <RegionIndicator circle={activeRegionCircle} />
      {showSidebar && (
        <AircraftSidebar
          aircraft={regionalAircraft}
          selectedIcao24={selectedIcao}
          onSelectAircraft={handleSelect}
          status={status}
          lastUpdate={lastUpdate}
          isSubscribed={isSubscribed}
        />
      )}
    </>
  );
}
