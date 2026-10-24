import * as Cesium from "cesium";

type GetViewer = () => Cesium.Viewer | undefined;

const ICAO24_PATTERN = /^[0-9a-f]{6}$/i;

// A geocoder service that resolves visible aircraft first and otherwise
// delegates to the same Cesium ion geocoder used by Viewer by default.
export class AircraftGeocoderService implements Cesium.GeocoderService {
  private readonly getViewer: GetViewer;
  private fallback: Cesium.IonGeocoderService | null = null;
  private readonly aircraftDestinations = new WeakMap<object, string>();

  constructor(getViewer: GetViewer) {
    this.getViewer = getViewer;
  }

  get credit(): Cesium.Credit | undefined {
    return this.fallback?.credit;
  }

  async geocode(
    query: string,
    type: Cesium.GeocodeType = Cesium.GeocodeType.SEARCH
  ): Promise<Cesium.GeocoderService.Result[]> {
    const viewer = this.getViewer();
    if (!viewer) return [];

    const icao24 = query.trim().toLowerCase();
    if (ICAO24_PATTERN.test(icao24)) {
      const entity = viewer.entities.getById(`aircraft-${icao24}`);
      const destination = entity?.position?.getValue(viewer.clock.currentTime);
      if (entity && destination) {
        this.aircraftDestinations.set(destination, icao24);
        return [
          {
            displayName: `${icao24.toUpperCase()} — ${entity.name ?? "Aircraft"}`,
            destination,
          },
        ];
      }
      // Six hexadecimal characters are always treated as an aircraft lookup.
      // Do not fall through to place geocoding, which would incorrectly move
      // the regional subscription for an ICAO search.
      return [];
    }

    this.fallback ??= new Cesium.IonGeocoderService({ scene: viewer.scene });
    return this.fallback.geocode(query, type);
  }

  takeAircraftIcao(destination: Cesium.Cartesian3 | Cesium.Rectangle) {
    const icao24 = this.aircraftDestinations.get(destination);
    if (icao24) this.aircraftDestinations.delete(destination);
    return icao24;
  }
}
