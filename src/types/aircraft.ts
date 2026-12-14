// One reported state of an aircraft (see GLOSSARY.md). Shared by client and
// server. Fields are nullable because not every provider supplies every field
// (e.g. adsb.lol has no originCountry).
export interface AircraftFix {
  icao24: string;
  callsign: string | null;
  originCountry: string | null;
  timePosition: number | null;
  lastContact: number;
  longitude: number | null;
  latitude: number | null;
  baroAltitude: number | null;
  onGround: boolean;
  velocity: number | null;
  trueTrack: number | null;
  verticalRate: number | null;
  geoAltitude: number | null;
  squawk: string | null;
  spi: boolean | null;
  positionSource: number | null;
  category: number | null;
  typecode: string | null;
  iconType: string;
}

// Health of the polling feed, mapped from TanStack Query state.
export type AircraftFeedStatus = "connecting" | "connected" | "disconnected";
