import { createServerFn } from "@tanstack/react-start";
import { exactCenter, type RegionRequest } from "../region-key";
import { initAircraftDb } from "./aircraft-db";
import { getProvider } from "./providers";
import type { AircraftFix } from "./providers";

// N clients polling the same normalized region/aircraft share one upstream
// adsb.lol fetch per cache window. The regional default matches its client
// polling interval so staggered clients cannot increase upstream frequency.
const REGION_CACHE_TTL_MS =
  Number(process.env.REGION_CACHE_TTL_MS) || 20_000;
const TRACK_TTL_MS = Number(process.env.TRACK_POLL_MS) || 5_000;
const IDLE_EVICT_MS = 5 * 60_000;
const MAX_BACKOFF_MS = 60_000;

export interface RegionPayload {
  timestamp: number;
  count: number;
  aircraft: AircraftFix[];
}

export interface TrackedAircraftPayload {
  timestamp: number;
  aircraft: AircraftFix | null;
}

interface CacheEntry<T> {
  data: T | null;
  timestamp: number;
  inflight: Promise<T> | null;
  lastAccess: number;
  failureCount: number;
  // Wall-clock time before which this key must not touch upstream again.
  retryAfter: number;
}

const regionCache = new Map<string, CacheEntry<RegionPayload>>();
const trackCache = new Map<string, CacheEntry<TrackedAircraftPayload>>();

const regionalProvider = getProvider("regional");
const trackingProvider = getProvider("tracking");

let dbReady: Promise<void> | null = null;
const ensureDb = () => (dbReady ??= initAircraftDb());

// Entries have no release() anymore, so drop anything nobody polls.
function sweep<T>(cache: Map<string, CacheEntry<T>>): void {
  const now = Date.now();
  for (const [key, entry] of cache) {
    if (!entry.inflight && now - entry.lastAccess > IDLE_EVICT_MS) {
      cache.delete(key);
    }
  }
}

async function cachedFetch<T>(
  cache: Map<string, CacheEntry<T>>,
  key: string,
  ttlMs: number,
  fetcher: () => Promise<T>
): Promise<T> {
  sweep(cache);
  const now = Date.now();
  let entry = cache.get(key);
  if (!entry) {
    entry = {
      data: null,
      timestamp: 0,
      inflight: null,
      lastAccess: now,
      failureCount: 0,
      retryAfter: 0,
    };
    cache.set(key, entry);
  }
  entry.lastAccess = now;

  if (entry.data !== null && now - entry.timestamp < ttlMs) return entry.data;
  if (entry.inflight) return entry.inflight;

  const current = entry;
  // Backing off after a failure: serve the last good payload rather than
  // re-asking upstream every TTL while it is telling us to stop.
  if (now < current.retryAfter) {
    if (current.data !== null) return current.data;
    throw new Error(
      `upstream backing off for ${key} (${current.retryAfter - now}ms left)`
    );
  }

  current.inflight = (async () => {
    try {
      const data = await fetcher();
      current.data = data;
      current.timestamp = Date.now();
      current.failureCount = 0;
      current.retryAfter = 0;
      return data;
    } catch (err) {
      current.failureCount += 1;
      const backoffMs = Math.min(
        ttlMs * 2 ** current.failureCount,
        MAX_BACKOFF_MS
      );
      current.retryAfter = Date.now() + backoffMs;
      console.warn(
        `aircraft fetch failed for ${key} (attempt ${current.failureCount}), backing off ${backoffMs}ms`,
        err
      );
      // Stale data beats no data: the client keeps dead-reckoning from it.
      if (current.data !== null) return current.data;
      throw err;
    } finally {
      current.inflight = null;
    }
  })();
  return current.inflight;
}

function isValidCircle(c: unknown): c is RegionRequest {
  if (!c || typeof c !== "object") return false;
  const obj = c as Record<string, unknown>;
  return (
    typeof obj.lat === "number" &&
    typeof obj.lon === "number" &&
    typeof obj.radiusNm === "number" &&
    Number.isFinite(obj.lat) &&
    Number.isFinite(obj.lon) &&
    Number.isFinite(obj.radiusNm) &&
    obj.radiusNm > 0 &&
    obj.lon >= -180 &&
    obj.lon <= 180 &&
    obj.lat >= -90 &&
    obj.lat <= 90
  );
}

export const getRegionAircraft = createServerFn({ method: "GET" })
  .validator((input: RegionRequest): RegionRequest => {
    if (!isValidCircle(input)) throw new Error("Invalid region circle");
    return input;
  })
  .handler(async ({ data }): Promise<RegionPayload> => {
    await ensureDb();
    // Normalize server-side so cache keys stay canonical regardless of input.
    const { key, circle } = exactCenter(
      { lat: data.lat, lon: data.lon },
      data.radiusNm
    );
    return cachedFetch(regionCache, key, REGION_CACHE_TTL_MS, async () => {
      const aircraft = (await regionalProvider.fetchCircle?.(circle)) ?? [];
      return { timestamp: Date.now(), count: aircraft.length, aircraft };
    });
  });

export const getTrackedAircraft = createServerFn({ method: "GET" })
  .validator((input: string): string => {
    if (typeof input !== "string" || !/^[0-9a-f]{6}$/i.test(input)) {
      throw new Error("Invalid icao24");
    }
    return input.toLowerCase();
  })
  .handler(async ({ data: icao24 }): Promise<TrackedAircraftPayload> => {
    await ensureDb();
    return cachedFetch(trackCache, icao24, TRACK_TTL_MS, async () => {
      const aircraft = (await trackingProvider.fetchByIcao?.(icao24)) ?? null;
      return { timestamp: Date.now(), aircraft };
    });
  });
