import { enrichWithMetadata } from "./enrich";
import { UpstreamUnavailableError } from "./types";
import type {
  AircraftSnapshot,
  FlightCircle,
  FlightDataProvider,
} from "./types";

interface AdsbLolAircraft {
  hex: string;
  flight?: string;
  r?: string;
  t?: string;
  alt_baro?: number | "ground";
  alt_geom?: number;
  gs?: number;
  track?: number;
  baro_rate?: number;
  geom_rate?: number;
  squawk?: string;
  category?: string;
  lat?: number;
  lon?: number;
  seen?: number;
  emergency?: string;
}

interface AdsbLolResponse {
  ac: AdsbLolAircraft[];
  msg: string;
  now: number;
  total: number;
  ctime: number;
  ptime: number;
}

const FT_TO_M = 0.3048;
const KT_TO_MPS = 0.514444;
const FPM_TO_MPS = 0.00508;
const BASE = "https://api.adsb.lol/v2";
const REQUEST_TIMEOUT_MS =
  Number(process.env.ADSBLOL_REQUEST_TIMEOUT_MS) || 8_000;

// adsb.lol answers 403 ("User-Agent too generic; include valid contact info")
// to anonymous clients, so identify the app and point at somewhere reachable.
const USER_AGENT =
  process.env.ADSBLOL_USER_AGENT ||
  "nexus/0.1.0 (+https://github.com/derek-cook/nexus)";

// adsb.lol rate-limits per IP, not per region/aircraft, so per-cache-key
// dedupe upstream can't bound our outbound rate: every hot key funnels
// through the schedule below instead.
const MIN_REQUEST_INTERVAL_MS =
  Number(process.env.ADSBLOL_MIN_INTERVAL_MS) || 1_000;
// A caller queued behind more than this gives up rather than answering long
// after its poll window closed — the cache layer serves stale data instead.
const MAX_QUEUE_WAIT_MS = 5_000;
// Fallback pause when a 429 arrives without a usable Retry-After.
const DEFAULT_COOLDOWN_MS = 30_000;
const MAX_COOLDOWN_MS = 5 * 60_000;

// Earliest wall-clock time the next request may leave, and a hard stop set
// from 429 responses. Module-level: one schedule for the whole process.
let nextSlotAt = 0;
let cooldownUntil = 0;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// Retry-After is either delta-seconds or an HTTP date.
function parseRetryAfter(header: string | null): number | null {
  if (!header) return null;
  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
  const date = Date.parse(header);
  if (Number.isNaN(date)) return null;
  return Math.max(0, date - Date.now());
}

// Reserve the next send slot, or refuse outright. Reserving before the await
// is what serializes concurrent callers: each one claims a distinct slot.
async function acquireSlot(operation: string): Promise<void> {
  const now = Date.now();
  if (now < cooldownUntil) {
    throw new UpstreamUnavailableError(
      operation,
      `rate-limited for another ${cooldownUntil - now}ms`
    );
  }
  const startAt = Math.max(now, nextSlotAt);
  const waitMs = startAt - now;
  if (waitMs > MAX_QUEUE_WAIT_MS) {
    throw new UpstreamUnavailableError(
      operation,
      `request queue backed up ${waitMs}ms`
    );
  }
  nextSlotAt = startAt + MIN_REQUEST_INTERVAL_MS;
  if (waitMs > 0) await sleep(waitMs);
}

async function fetchAdsbLol(
  operation: string,
  url: string
): Promise<AdsbLolResponse> {
  await acquireSlot(operation);

  const startedAt = performance.now();
  let status = "no-response";

  try {
    const response = await fetch(url, {
      headers: { accept: "application/json", "user-agent": USER_AGENT },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    status = String(response.status);

    if (!response.ok) {
      // 429/503 mean "stop asking", so gate every caller, not just this key.
      if (response.status === 429 || response.status === 503) {
        const retryAfterMs =
          parseRetryAfter(response.headers.get("retry-after")) ??
          DEFAULT_COOLDOWN_MS;
        cooldownUntil = Date.now() + Math.min(retryAfterMs, MAX_COOLDOWN_MS);
        console.warn(
          `adsb.lol ${operation} throttled, pausing all requests until ${new Date(cooldownUntil).toISOString()}`
        );
        throw new UpstreamUnavailableError(
          operation,
          `HTTP ${response.status}`
        );
      }

      const body = await response.text();
      console.error(`adsb.lol ${operation} failed`, {
        url,
        status: response.status,
        statusText: response.statusText,
        body: body.slice(0, 500),
      });
      throw new UpstreamUnavailableError(operation, `HTTP ${response.status}`);
    }

    return (await response.json()) as AdsbLolResponse;
  } catch (err) {
    if (err instanceof UpstreamUnavailableError) throw err;
    // Timeouts arrive as AbortError/TimeoutError from AbortSignal.timeout.
    throw new UpstreamUnavailableError(
      operation,
      err instanceof Error ? err.message : String(err)
    );
  } finally {
    const durationMs = Math.round(performance.now() - startedAt);
    console.log(`adsb.lol ${operation} request took ${durationMs}ms`, {
      url,
      status,
    });
  }
}

// Map ADS-B Mode-S emitter category strings (e.g. "A2") to the integer
// numbering used by OpenSky and our local aircraft-db classifyByCategory.
function adsbCategoryToInt(cat: string | undefined): number | null {
  if (!cat || cat.length !== 2) return null;
  const set = cat[0];
  const idx = Number.parseInt(cat[1] ?? "", 10);
  if (Number.isNaN(idx)) return null;
  if (set === "A") {
    if (idx === 0) return 0;
    return idx + 1; // A1=2 (Light), ..., A7=8 (Rotorcraft)
  }
  if (set === "B") {
    if (idx === 0) return 0;
    if (idx >= 1 && idx <= 4) return idx + 8; // glider/LTA/parachutist/ultralight
    if (idx === 6) return 14; // UAV
    if (idx === 7) return 15; // space
  }
  if (set === "C") return 15 + idx; // surface vehicles & obstacles
  return null;
}

function mapAdsbAircraft(
  ac: AdsbLolAircraft,
  responseNow: number
): AircraftSnapshot {
  const onGround = ac.alt_baro === "ground";
  const baroFeet = typeof ac.alt_baro === "number" ? ac.alt_baro : null;
  const geomFeet = typeof ac.alt_geom === "number" ? ac.alt_geom : null;
  const verticalFpm =
    ac.baro_rate !== undefined
      ? ac.baro_rate
      : ac.geom_rate !== undefined
        ? ac.geom_rate
        : null;
  const seenSec = ac.seen ?? 0;
  const lastContact = Math.floor((responseNow - seenSec * 1000) / 1000);

  return {
    icao24: ac.hex.toLowerCase(),
    callsign: ac.flight ? ac.flight.trim() || null : null,
    originCountry: null,
    timePosition: lastContact,
    lastContact,
    longitude: ac.lon ?? null,
    latitude: ac.lat ?? null,
    baroAltitude: baroFeet !== null ? baroFeet * FT_TO_M : null,
    geoAltitude: geomFeet !== null ? geomFeet * FT_TO_M : null,
    onGround,
    velocity: ac.gs !== undefined ? ac.gs * KT_TO_MPS : null,
    trueTrack: ac.track ?? null,
    verticalRate: verticalFpm !== null ? verticalFpm * FPM_TO_MPS : null,
    squawk: ac.squawk ?? null,
    spi: null,
    positionSource: null,
    category: adsbCategoryToInt(ac.category),
    typecode: ac.t || null,
    iconType: "unknown",
  };
}

// Both fetchers let UpstreamUnavailableError propagate: the cache layer needs
// to tell "upstream refused" apart from "nothing is flying here", or a 429
// overwrites good data and we re-ask one TTL later, forever.
async function fetchCircle(circle: FlightCircle): Promise<AircraftSnapshot[]> {
  const radius = Math.min(circle.radiusNm, 250);
  const url = `${BASE}/lat/${circle.lat}/lon/${circle.lon}/dist/${radius}`;
  const data = await fetchAdsbLol("fetchCircle", url);
  const mapped = (data.ac ?? []).map((ac) => mapAdsbAircraft(ac, data.now));
  return enrichWithMetadata(mapped);
}

async function fetchByIcao(icao24: string): Promise<AircraftSnapshot | null> {
  const url = `${BASE}/hex/${icao24.toLowerCase()}`;
  const data = await fetchAdsbLol("fetchByIcao", url);
  const ac = data.ac?.[0];
  if (!ac) return null;
  const snap = mapAdsbAircraft(ac, data.now);
  enrichWithMetadata([snap]);
  return snap;
}

export const adsbLolProvider: FlightDataProvider = {
  name: "adsblol",
  fetchCircle,
  fetchByIcao,
};
