// Client-side aircraft state shape. Structurally compatible with the server's
// AircraftSnapshot (src/server/providers/types.ts) so server-fn payloads
// assign directly.
export interface AircraftState {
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
  typecode: string | null;
  iconType: string;
}

// Health of the polling feed, mapped from TanStack Query state.
export type AircraftFeedStatus = "connecting" | "connected" | "disconnected";
