import { dns } from "bun";

export type AddressFamily = 4 | 6;
export type IpFamilyMode = "auto" | "4" | "6" | "system";
export type RequestFamily = AddressFamily | "system";

interface AddressCache {
  addresses: string[];
  expiresAt: number;
}

interface HostState {
  addressCaches: Partial<Record<AddressFamily, AddressCache>>;
  addressCursors: Record<AddressFamily, number>;
  preferredFamily: AddressFamily | null;
}

interface RequestCandidate {
  family: RequestFamily;
  requestUrl: string;
  headers: Headers;
  tls?: { serverName: string };
}

export interface IpFamilyFetchResult {
  response: Response;
  requestUrl: string;
  family: RequestFamily;
}

interface IpFamilyFetchOptions {
  operation: string;
  url: string;
  host: string;
  mode: IpFamilyMode;
  timeoutMs: number;
  headers?: HeadersInit;
  dnsCacheMs?: number;
}

const DEFAULT_DNS_CACHE_MS = 5 * 60_000;
const hostStates = new Map<string, HostState>();

export function parseIpFamilyMode(
  modeValue: string | undefined,
  legacyForceIpv4: string | undefined,
  disableIpv6: string | undefined = undefined
): IpFamilyMode {
  const mode = modeValue?.toLowerCase();
  if (mode === "4" || mode === "ipv4") return "4";
  if (mode === "6" || mode === "ipv6") return "6";
  if (mode === "system") return "system";

  // Legacy override from the previous IPv4-only workaround.
  if (legacyForceIpv4 === "true") return "4";
  if (legacyForceIpv4 === "false") return "system";

  if (disableIpv6 === "1") return "4";

  return "auto";
}

export function responseHeaders(response: Response): Record<string, string> {
  const headers: Record<string, string> = {};
  response.headers.forEach((value, key) => {
    headers[key] = value;
  });
  return headers;
}

export async function fetchWithIpFamilyFallback({
  operation,
  url,
  host,
  mode,
  timeoutMs,
  headers,
  dnsCacheMs = DEFAULT_DNS_CACHE_MS,
}: IpFamilyFetchOptions): Promise<IpFamilyFetchResult | null> {
  const state = hostState(host);
  const candidates = await requestCandidates({
    url,
    host,
    mode,
    headers,
    dnsCacheMs,
    state,
  });
  const errors: unknown[] = [];

  for (const candidate of candidates) {
    try {
      const response = await fetch(candidate.requestUrl, {
        headers: candidate.headers,
        tls: candidate.tls,
        signal: AbortSignal.timeout(timeoutMs),
      });

      if (candidate.family !== "system") {
        state.preferredFamily = candidate.family;
      }

      return {
        response,
        requestUrl: candidate.requestUrl,
        family: candidate.family,
      };
    } catch (error) {
      errors.push({
        family: candidate.family,
        requestUrl: candidate.requestUrl,
        error,
      });
      if (candidate.family === state.preferredFamily) {
        state.preferredFamily = null;
      }
      console.warn(`${host} ${operation} candidate failed`, {
        url,
        requestUrl: candidate.requestUrl,
        family: candidate.family,
        timeoutMs,
        error,
      });
    }
  }

  console.error(`${host} ${operation} failed on all network candidates`, {
    url,
    mode,
    errors,
  });
  return null;
}

function hostState(host: string): HostState {
  const existing = hostStates.get(host);
  if (existing) return existing;

  const state: HostState = {
    addressCaches: {},
    addressCursors: { 4: 0, 6: 0 },
    preferredFamily: null,
  };
  hostStates.set(host, state);
  return state;
}

async function requestCandidates({
  url,
  host,
  mode,
  headers,
  dnsCacheMs,
  state,
}: {
  url: string;
  host: string;
  mode: IpFamilyMode;
  headers: HeadersInit | undefined;
  dnsCacheMs: number;
  state: HostState;
}): Promise<RequestCandidate[]> {
  if (mode === "system") {
    return [
      {
        family: "system",
        requestUrl: url,
        headers: new Headers(headers),
      },
    ];
  }

  const candidates: RequestCandidate[] = [];
  const dnsErrors: unknown[] = [];
  for (const family of familyOrder(mode, state.preferredFamily)) {
    try {
      candidates.push(
        await candidateForFamily({
          url,
          host,
          family,
          headers,
          dnsCacheMs,
          state,
        })
      );
    } catch (error) {
      dnsErrors.push({ family, error });
    }
  }

  if (candidates.length > 0) return candidates;

  console.warn(`${host} DNS family resolution failed; using system DNS path`, {
    mode,
    errors: dnsErrors,
  });
  return [
    {
      family: "system",
      requestUrl: url,
      headers: new Headers(headers),
    },
  ];
}

function familyOrder(
  mode: IpFamilyMode,
  preferredFamily: AddressFamily | null
): AddressFamily[] {
  if (mode === "4") return [4];
  if (mode === "6") return [6];
  if (mode === "system") return [];
  if (preferredFamily === 4) return [4, 6];
  if (preferredFamily === 6) return [6, 4];
  return [6, 4];
}

async function candidateForFamily({
  url,
  host,
  family,
  headers,
  dnsCacheMs,
  state,
}: {
  url: string;
  host: string;
  family: AddressFamily;
  headers: HeadersInit | undefined;
  dnsCacheMs: number;
  state: HostState;
}): Promise<RequestCandidate> {
  const addresses = await resolveAddresses(host, family, dnsCacheMs, state);
  const address = addresses[state.addressCursors[family] % addresses.length]!;
  state.addressCursors[family]++;

  const requestHeaders = new Headers(headers);
  requestHeaders.set("host", host);

  return {
    family,
    requestUrl: literalRequestUrl(url, address),
    headers: requestHeaders,
    tls: { serverName: host },
  };
}

async function resolveAddresses(
  host: string,
  family: AddressFamily,
  dnsCacheMs: number,
  state: HostState
): Promise<string[]> {
  const cached = state.addressCaches[family];
  if (cached && cached.expiresAt > Date.now()) {
    return cached.addresses;
  }

  const lookup = await dns.lookup(host, {
    family,
    socketType: "tcp",
    port: 443,
  });
  const addresses = lookup
    .filter((entry) => entry.family === family)
    .map((entry) => entry.address);

  if (addresses.length === 0) {
    throw new Error(`No IPv${family} addresses resolved for ${host}`);
  }

  state.addressCaches[family] = {
    addresses,
    expiresAt: Date.now() + dnsCacheMs,
  };
  return addresses;
}

function literalRequestUrl(url: string, address: string): string {
  const requestUrl = new URL(url);
  requestUrl.hostname = address.includes(":") ? `[${address}]` : address;
  return requestUrl.toString();
}
