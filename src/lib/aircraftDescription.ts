import type { AircraftState } from "../types/aircraft";

const METERS_TO_FEET = 3.28084;
const MPS_TO_KNOTS = 1.94384;
const MPS_TO_FPM = 196.8504;

function escapeHtml(value: string): string {
  return value.replace(
    /[&<>'"]/g,
    (character) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        "'": "&#39;",
        '"': "&quot;",
      })[character]!
  );
}

function text(value: string | null): string {
  return escapeHtml(value?.trim() || "—");
}

function feet(value: number | null): string {
  return value === null
    ? "—"
    : `${Math.round(value * METERS_TO_FEET).toLocaleString()} ft`;
}

function row(label: string, value: string): string {
  return `<tr><th>${label}</th><td>${value}</td></tr>`;
}

export function aircraftDescription(ac: AircraftState): string {
  const position =
    ac.latitude === null || ac.longitude === null
      ? "—"
      : `${ac.latitude.toFixed(5)}°, ${ac.longitude.toFixed(5)}°`;
  const speed =
    ac.velocity === null
      ? "—"
      : `${Math.round(ac.velocity * MPS_TO_KNOTS).toLocaleString()} kt`;
  const track =
    ac.trueTrack === null ? "—" : `${Math.round(ac.trueTrack)}°`;
  const verticalRate =
    ac.verticalRate === null
      ? "—"
      : `${Math.round(ac.verticalRate * MPS_TO_FPM).toLocaleString()} ft/min`;
  const lastContact = new Date(ac.lastContact * 1000).toLocaleString();

  return `<table class="cesium-infoBox-defaultTable"><tbody>${[
    row("Callsign", text(ac.callsign)),
    row("ICAO24", escapeHtml(ac.icao24.toUpperCase())),
    row("Aircraft type", text(ac.typecode)),
    row("Category", text(ac.iconType)),
    row("Origin country", text(ac.originCountry)),
    row("Status", ac.onGround ? "On ground" : "Airborne"),
    row("Position", position),
    row("Barometric altitude", feet(ac.baroAltitude)),
    row("Geometric altitude", feet(ac.geoAltitude)),
    row("Ground speed", speed),
    row("Track", track),
    row("Vertical rate", verticalRate),
    row("Squawk", text(ac.squawk)),
    row("Last contact", escapeHtml(lastContact)),
  ].join("")}</tbody></table>`;
}
