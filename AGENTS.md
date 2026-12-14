# Nexus

Real-time aircraft tracker on a 3D globe / 2D map. TanStack Start (SPA mode) serves the
client and the server functions; Cesium renders, Resium wraps it for React. Aircraft
data comes from adsb.lol through server functions with a server-side cache, and the
client polls them with TanStack Query.

Commands live in `package.json`; env vars and their defaults in `.env.example`.

## Constraints

- **Erasable TypeScript only.** The scripts in `scripts/` run on Node's native type-stripping,
  so `erasableSyntaxOnly` is on repo-wide: write `as const` objects and plain modules
  in place of enums, namespaces, and constructor parameter properties.
- **`CESIUM_BASE_URL` comes first.** `src/client.tsx` sets it before any Cesium import;
  keep it the first statement. Cesium's static assets are copied by Vite plugins
  (`vite.config.ts`), so `public/cesium/` stays out of source control.
- **`src/routeTree.gen.ts` is generated** by the Start plugin. Add routes as files in
  `src/routes/`.

## adsb.lol

API docs: https://api.adsb.lol/docs. It offers only circle queries (≤ 250 NM) and
per-aircraft lookups, with no worldwide feed, and it rate-limits per IP.

- Every upstream call goes through the provider's process-wide throttle
  (`src/server/providers/adsblol.ts`). Per-key caching alone cannot bound the outbound rate.
- Upstream failures throw rather than returning an empty list, so a throttle is never
  cached as "no aircraft". Callers keep serving the last good payload.
- Regional results are additive: entities are removed when they go unseen for a while,
  not when one poll omits them.

For offline work, set both `FLIGHT_PROVIDER_REGIONAL` and `FLIGHT_PROVIDER_TRACKING`
to `mock`.

## Cesium / Resium

Treat `Viewer` as an imperative root that should rarely rerender or recreate.

- Keep `src/components/App.tsx` static: it composes `Viewer` children.
- State lives in `Viewer` children, which drive the viewer imperatively
  (`viewer.selectedEntity`, `viewer.trackedEntity`), not lifted into `App`.
- Changing a read-only Resium prop (e.g. `sceneMode`, `imageryProvider`) destroys and
  recreates the Cesium object. Read `ResiumGuide.md` before writing a Resium component.

Cesium API: https://cesium.com/learn/cesiumjs/ref-doc/ ·
Examples: https://github.com/CesiumGS/cesium/tree/main/packages/sandcastle/gallery

## Aircraft metadata

`data/aircraft-db.json` (icao24 → type/icon) is optional and built by the
`*-aircraft-db` scripts. Without it, the server falls back to ADS-B category.
