import { adsbLolProvider } from "./adsblol";
import { mockProvider } from "./mock";
import type { AircraftProvider, ProviderRole } from "./types";

const providers: Record<string, AircraftProvider> = {
  adsblol: adsbLolProvider,
  mock: mockProvider,
};

const ROLE_DEFAULTS: Record<ProviderRole, string> = {
  regional: "adsblol",
  tracking: "adsblol",
};

export function getProvider(role: ProviderRole): AircraftProvider {
  const envKey = `FLIGHT_PROVIDER_${role.toUpperCase()}`;
  const requested = process.env[envKey] || ROLE_DEFAULTS[role];
  const provider = providers[requested];
  if (!provider) {
    console.warn(
      `Unknown provider "${requested}" for role ${role}, falling back to mock`
    );
    return mockProvider;
  }
  return provider;
}

export type {
  AircraftFix,
  FlightBounds,
  RegionCircle,
  AircraftProvider,
  ProviderRole,
} from "./types";

export { UpstreamUnavailableError } from "./types";
