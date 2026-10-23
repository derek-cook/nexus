import { useCallback, useEffect, useRef, useState } from "react";
import { useCesium } from "resium";
import * as Cesium from "cesium";
import type { AircraftState } from "../types/aircraft";
import { useRegionalAircraft } from "./useRegionalAircraft";
import { useTrackedAircraft } from "./useTrackedAircraft";
import { useViewportBounds } from "./useViewportBounds";
import {
  aircraftInterpolation,
  type AircraftBaseline,
} from "../lib/aircraftInterpolation";
import { aircraftDescription } from "../lib/aircraftDescription";
import { getAircraftIconUrl } from "../lib/aircraftIcons";
import type { RegionCenter } from "../region-key";

// Regional polls are additive, so entity removal is time-based: anything not
// seen in any batch for this long is swept (covers aircraft leaving the
// region and regions panned away from). The tracked aircraft is exempt.
const STALE_ENTITY_MS = 60_000;

// Set to false to disable aircraft-to-ground perspective lines and all of
// their associated update work.
const ENABLE_GROUND_TETHERS = true;

// Camera height, in metres, a 2D tracking session settles at. In 2D the
// orthographic frustum width is the camera height (Camera.setView maps one to
// the other), so this is also how much map ends up visible across the viewport.
const TRACK_2D_HEIGHT = 15_000;

// Validation mode: subscribe directly to a known-flying icao24 via the
// track channel only (global + regional disabled). On the first track fix
// the orchestration hook auto-engages viewer.trackedEntity so the camera
// follow + CallbackPositionProperty swap kicks in without manual UI.
// Set to "" to disable.
const VALIDATE_TRACK_ICAO: string = "";

interface VisualFields {
  typecode: string | null;
  iconType: string;
  onGround: boolean;
  trueTrack: number | null;
}

interface TrackedTether {
  icao24: string;
  line: Cesium.Polyline | null;
}

// Position for non-tracked aircraft. Airborne aircraft use their reported
// altitude as height above the ellipsoid. Landed aircraft are seated on the
// terrain surface by reading the loaded terrain height: forcing them to
// ellipsoid height 0 would bury them underground at high-elevation airports
// (e.g. Denver at ~1655m).
//
// We read the terrain height instead of setting the graphic's heightReference
// to CLAMP_TO_GROUND on purpose: a clamped entity `point` is silently
// re-rendered by Cesium as a generated-texture billboard (see PointVisualizer),
// which draws visibly larger than the GPU point primitive used for airborne
// aircraft. Keeping heightReference NONE keeps both rendering as point
// primitives at a consistent size.
function aircraftCartesian(
  ac: AircraftState,
  globe: Cesium.Globe
): Cesium.Cartesian3 {
  let altitude: number;
  if (ac.onGround) {
    const carto = Cesium.Cartographic.fromDegrees(ac.longitude!, ac.latitude!);
    altitude = globe.getHeight(carto) ?? 0;
  } else {
    altitude = ac.geoAltitude ?? ac.baroAltitude ?? 0;
  }
  return Cesium.Cartesian3.fromDegrees(ac.longitude!, ac.latitude!, altitude);
}

// The tracked aircraft is a glTF model, which has no point→billboard size
// quirk, so it clamps to terrain via heightReference. Forcing its position to
// ellipsoid height 0 would otherwise bury it underground at high-elevation
// airports.
function groundHeightReference(onGround: boolean): Cesium.HeightReference {
  return onGround
    ? Cesium.HeightReference.CLAMP_TO_GROUND
    : Cesium.HeightReference.NONE;
}

function baselineCartesian(b: AircraftBaseline): Cesium.Cartesian3 {
  return Cesium.Cartesian3.fromDegrees(b.longitude, b.latitude, b.altitude);
}

function updateTetherPositions(
  positions: Cesium.Cartesian3[],
  position: Cesium.Cartesian3,
  globe: Cesium.Globe,
  cartographic: Cesium.Cartographic
): void {
  Cesium.Cartesian3.clone(position, positions[0]);
  const ground = Cesium.Cartographic.fromCartesian(
    position,
    globe.ellipsoid,
    cartographic
  );
  Cesium.Cartesian3.fromRadians(
    ground.longitude,
    ground.latitude,
    globe.getHeight(ground) ?? 0,
    globe.ellipsoid,
    positions[1]
  );
}

function makeTetherMaterial(): Cesium.Material {
  return Cesium.Material.fromType(Cesium.Material.ColorType, {
    color: Cesium.Color.WHITE.withAlpha(0.35),
  });
}

function applyGraphics(
  entity: Cesium.Entity,
  visual: VisualFields,
  isTracked: boolean,
  is2D: boolean
) {
  entity.billboard = undefined;
  entity.point = undefined;
  entity.model = undefined;

  if (is2D) {
    entity.billboard = new Cesium.BillboardGraphics({
      image: getAircraftIconUrl(visual.typecode, visual.iconType),
      color: visual.onGround ? Cesium.Color.GRAY : Cesium.Color.YELLOW,
      width: 32,
      height: 32,
      rotation: -Cesium.Math.toRadians(visual.trueTrack ?? 0),
      alignedAxis: Cesium.Cartesian3.UNIT_Z,
      verticalOrigin: Cesium.VerticalOrigin.CENTER,
      horizontalOrigin: Cesium.HorizontalOrigin.CENTER,
      disableDepthTestDistance: Number.POSITIVE_INFINITY,
    });
  } else if (isTracked) {
    entity.model = new Cesium.ModelGraphics({
      uri: "/models/Cesium_Air.glb",
      maximumScale: 20000,
      heightReference: groundHeightReference(visual.onGround),
    });
  } else {
    entity.point = new Cesium.PointGraphics({
      pixelSize: 6,
      color: visual.onGround ? Cesium.Color.GRAY : Cesium.Color.YELLOW,
      outlineColor: Cesium.Color.BLACK,
      outlineWidth: 1,
    });
  }
}

function updateMutableGraphics(entity: Cesium.Entity, visual: VisualFields) {
  if (entity.billboard) {
    entity.billboard.rotation = new Cesium.ConstantProperty(
      -Cesium.Math.toRadians(visual.trueTrack ?? 0)
    );
    entity.billboard.color = new Cesium.ConstantProperty(
      visual.onGround ? Cesium.Color.GRAY : Cesium.Color.YELLOW
    );
  } else if (entity.point) {
    entity.point.color = new Cesium.ConstantProperty(
      visual.onGround ? Cesium.Color.GRAY : Cesium.Color.YELLOW
    );
  }
}

function updateDescription(entity: Cesium.Entity, ac: AircraftState): void {
  const description = aircraftDescription(ac);
  if (entity.description instanceof Cesium.ConstantProperty) {
    entity.description.setValue(description);
  } else {
    entity.description = new Cesium.ConstantProperty(description);
  }
}

function makeTrackedPosition(icao24: string): Cesium.CallbackPositionProperty {
  return new Cesium.CallbackPositionProperty((time, result) => {
    if (!time) return undefined;
    const pos = aircraftInterpolation.getInterpolatedPosition(icao24, time);
    if (!pos) return undefined;
    return Cesium.Cartesian3.fromDegrees(
      pos.longitude,
      pos.latitude,
      pos.altitude,
      undefined,
      result
    );
  }, false);
}

function makeTrackedOrientation(icao24: string): Cesium.CallbackProperty {
  return new Cesium.CallbackProperty((time) => {
    if (!time) return undefined;
    const pos = aircraftInterpolation.getInterpolatedPosition(icao24, time);
    const baseline = aircraftInterpolation.getBaseline(icao24);
    if (!pos || !baseline) return undefined;
    const cart = Cesium.Cartesian3.fromDegrees(
      pos.longitude,
      pos.latitude,
      pos.altitude
    );
    const heading = Cesium.Math.toRadians((baseline.trueTrack ?? 0) - 90);
    const hpr = new Cesium.HeadingPitchRoll(heading, 0, 0);
    return Cesium.Transforms.headingPitchRollQuaternion(cart, hpr);
  }, false);
}

// In 2D the camera height is the orthographic frustum width, so setting the
// zoom is setting the frustum. Aspect ratio is carried over from whatever the
// frustum currently holds (the canvas is the fallback for a degenerate one).
function set2DZoom(camera: Cesium.Camera, canvas: HTMLCanvasElement): void {
  const frustum = camera.frustum;
  if (!(frustum instanceof Cesium.OrthographicOffCenterFrustum)) return;
  // Cesium types these as optional; in 2D they are always populated.
  const right = frustum.right ?? 0;
  const top = frustum.top ?? 0;
  const ratio =
    right > 0 ? top / right : canvas.clientHeight / canvas.clientWidth;
  frustum.right = TRACK_2D_HEIGHT / 2;
  frustum.left = -frustum.right;
  frustum.top = frustum.right * ratio;
  frustum.bottom = -frustum.top;
}

// Cesium frames a newly tracked entity from its bounding sphere. In 2D the
// aircraft is a billboard, and a billboard's bounding sphere has radius 0, so
// Camera falls back to its 100 m MINIMUM_ZOOM — the map lands at street level.
// The framing runs from the clock tick after `trackedEntity` is assigned, so it
// can only be undone afterwards, and no camera state says whether it has
// happened yet.
//
// So we set our zoom up front and then treat the frustum width as a sentinel:
// over the next few frames the only thing that changes it is Cesium's framing,
// so a width that is no longer ours means the framing just landed — restore the
// width and stop watching. If it never lands (Cesium skips the framing when the
// bounding sphere isn't available) the up-front value was already right, and the
// budget retires the listener. Comparing against the previous session's zoom
// instead would be ambiguous: switching aircraft without touching the zoom
// leaves the width already at the target, which reads as "nothing to do" one
// frame before Cesium narrows it.
//
// preUpdate is deliberate: CesiumWidget ticks the clock before Scene.render, so
// the framing and our correction land in the same frame — the 100 m view is
// never drawn.
function frameTracked2D(
  viewer: Cesium.Viewer,
  entity: Cesium.Entity
): Cesium.Event.RemoveCallback {
  set2DZoom(viewer.camera, viewer.scene.canvas);

  let framesLeft = 30;
  const remove = viewer.scene.preUpdate.addEventListener(() => {
    const frustum = viewer.camera.frustum;
    const framed =
      frustum instanceof Cesium.OrthographicOffCenterFrustum &&
      frustum.right !== TRACK_2D_HEIGHT / 2;
    if (framed) {
      set2DZoom(viewer.camera, viewer.scene.canvas);
    }
    if (
      framed ||
      --framesLeft <= 0 ||
      viewer.trackedEntity !== entity ||
      viewer.scene.mode !== Cesium.SceneMode.SCENE2D
    ) {
      remove();
    }
  });
  return remove;
}

// Single orchestration hook owning the viewer.entities collection. The data
// hooks call applyBatch via their onBatch callbacks, which mutates the Cesium
// scene imperatively (no React state churn for the bulk aircraft set).
interface UseAircraftEntitiesOptions {
  fixedRegionCenter?: RegionCenter;
  snapRegionToGrid?: boolean;
}

export function useAircraftEntities({
  fixedRegionCenter,
  snapRegionToGrid = true,
}: UseAircraftEntitiesOptions = {}) {
  const { viewer } = useCesium();
  const viewport = useViewportBounds(viewer);
  const center = fixedRegionCenter ?? viewport.center;
  const regionalEnabled =
    fixedRegionCenter !== undefined || viewport.regionalEnabled;

  const [sceneMode, setSceneMode] = useState<Cesium.SceneMode>(
    Cesium.SceneMode.SCENE2D
  );
  const [trackedIcao, setTrackedIcao] = useState<string | null>(null);
  const [selectedIcao, setSelectedIcao] = useState<string | null>(null);

  const entitiesRef = useRef<Map<string, Cesium.Entity>>(new Map());
  const positionPropsRef = useRef<Map<string, Cesium.ConstantPositionProperty>>(
    new Map()
  );
  // Latest visual fields per entity, kept alive for the entity's full lifetime
  // (including the grace window) — unlike interpolation baselines, which the
  // global poll prunes the instant an aircraft leaves a snapshot. The scene-mode
  // repaint reads this so grace-window entities still get redrawn for the new
  // mode instead of keeping stale graphics.
  const visualsRef = useRef<Map<string, VisualFields>>(new Map());
  const lastSeenRef = useRef<Map<string, number>>(new Map());
  const tethersRef = useRef<Map<string, Cesium.Polyline>>(new Map());
  const tetherCollectionRef = useRef<Cesium.PolylineCollection | null>(null);
  const trackedTetherCollectionRef = useRef<Cesium.PolylineCollection | null>(
    null
  );
  const trackedTetherRef = useRef<TrackedTether | null>(null);
  const tetherCartographicRef = useRef(new Cesium.Cartographic());
  const sceneModeRef = useRef<Cesium.SceneMode>(Cesium.SceneMode.SCENE2D);
  const trackedIcaoRef = useRef<string | null>(null);
  // Detaches the 2D tracking zoom watcher; null when none is attached.
  const trackZoomWatcherRef = useRef<Cesium.Event.RemoveCallback | null>(null);

  const setTetherPosition = useCallback(
    (
      icao24: string,
      entity: Cesium.Entity,
      position: Cesium.Cartesian3,
      onGround: boolean
    ) => {
      if (!ENABLE_GROUND_TETHERS || !viewer) return;
      const existing = tethersRef.current.get(icao24);
      if (onGround) {
        if (existing) existing.show = false;
        return;
      }

      const positions = existing?.positions ?? [
        new Cesium.Cartesian3(),
        new Cesium.Cartesian3(),
      ];
      updateTetherPositions(
        positions,
        position,
        viewer.scene.globe,
        tetherCartographicRef.current
      );
      if (existing) {
        existing.positions = positions;
        existing.show = trackedTetherRef.current?.icao24 !== icao24;
        return;
      }

      const collection = tetherCollectionRef.current;
      if (!collection) return;
      tethersRef.current.set(
        icao24,
        collection.add({
          id: entity,
          material: makeTetherMaterial(),
          positions,
          show: trackedTetherRef.current?.icao24 !== icao24,
          width: 1,
        })
      );
    },
    [viewer]
  );

  const syncTrackedTether = useCallback(
    (
      icao24: string | null,
      entity?: Cesium.Entity,
      position?: Cesium.Cartesian3,
      onGround = false
    ) => {
      if (!ENABLE_GROUND_TETHERS || !viewer) return;
      const current = trackedTetherRef.current;

      if (current && current.icao24 !== icao24) {
        const visual = visualsRef.current.get(current.icao24);
        const regionalLine = tethersRef.current.get(current.icao24);
        if (regionalLine) regionalLine.show = !visual?.onGround;
        if (current.line) {
          trackedTetherCollectionRef.current?.remove(current.line);
        }
        trackedTetherRef.current = null;
      }

      if (!icao24 || !entity || !position) return;
      const regionalLine = tethersRef.current.get(icao24);
      if (regionalLine) regionalLine.show = false;

      const same = trackedTetherRef.current?.icao24 === icao24;
      const trackedLine = same ? trackedTetherRef.current?.line : null;
      if (onGround) {
        if (trackedLine) {
          trackedTetherCollectionRef.current?.remove(trackedLine);
        }
        trackedTetherRef.current = { icao24, line: null };
        return;
      }

      const positions = trackedLine?.positions ?? [
        new Cesium.Cartesian3(),
        new Cesium.Cartesian3(),
      ];
      updateTetherPositions(
        positions,
        position,
        viewer.scene.globe,
        tetherCartographicRef.current
      );
      if (trackedLine) {
        trackedLine.positions = positions;
        return;
      }

      const collection = trackedTetherCollectionRef.current;
      if (!collection) return;
      trackedTetherRef.current = {
        icao24,
        line: collection.add({
          id: entity,
          material: makeTetherMaterial(),
          positions,
          width: 1,
        }),
      };
    },
    [viewer]
  );

  // Tethers use low-level PolylineCollections rather than Entity graphics.
  // Entity CallbackProperty positions make Cesium destroy and rebuild geometry
  // every frame. Separating regional and tracked lines also keeps the large
  // static vertex buffer out of the tracked line's per-frame update path.
  useEffect(() => {
    if (!ENABLE_GROUND_TETHERS || !viewer) return;
    const collection = viewer.scene.primitives.add(
      new Cesium.PolylineCollection()
    );
    const trackedCollection = viewer.scene.primitives.add(
      new Cesium.PolylineCollection()
    );
    collection.show = viewer.scene.mode !== Cesium.SceneMode.SCENE2D;
    trackedCollection.show = collection.show;
    tetherCollectionRef.current = collection;
    trackedTetherCollectionRef.current = trackedCollection;

    return () => {
      tethersRef.current.clear();
      trackedTetherRef.current = null;
      tetherCollectionRef.current = null;
      trackedTetherCollectionRef.current = null;
      if (!collection.isDestroyed()) {
        viewer.scene.primitives.remove(collection);
      }
      if (!trackedCollection.isDestroyed()) {
        viewer.scene.primitives.remove(trackedCollection);
      }
    };
  }, [viewer]);

  // Only the one tracked aircraft moves between API fixes. Update that single
  // line in place; every other tether remains static until its next batch.
  useEffect(() => {
    if (!ENABLE_GROUND_TETHERS || !viewer) return;
    const aircraftPosition = new Cesium.Cartesian3();
    const cartographic = new Cesium.Cartographic();
    const remove = viewer.scene.preUpdate.addEventListener((_scene, time) => {
      const collection = trackedTetherCollectionRef.current;
      const icao24 = trackedIcaoRef.current;
      if (!collection?.show || !icao24) return;

      const trackedTether = trackedTetherRef.current;
      const entity = entitiesRef.current.get(icao24);
      if (trackedTether?.icao24 !== icao24 || !trackedTether.line || !entity) {
        return;
      }
      const position = entity.position?.getValue(time, aircraftPosition);
      if (!position) return;

      const positions = trackedTether.line.positions;
      updateTetherPositions(
        positions,
        position,
        viewer.scene.globe,
        cartographic
      );
      trackedTether.line.positions = positions;
    });
    return remove;
  }, [viewer]);

  useEffect(() => {
    sceneModeRef.current = sceneMode;
  }, [sceneMode]);
  // trackedIcaoRef is updated synchronously inside the trackedEntityChanged
  // handler (below) so the entity property swap can happen on the same tick
  // Cesium activates camera follow.

  // Scene mode + terrain
  useEffect(() => {
    if (!viewer) return;
    setSceneMode(viewer.scene.mode);
    sceneModeRef.current = viewer.scene.mode;
    if (tetherCollectionRef.current) {
      tetherCollectionRef.current.show =
        viewer.scene.mode !== Cesium.SceneMode.SCENE2D;
    }
    if (trackedTetherCollectionRef.current) {
      trackedTetherCollectionRef.current.show =
        viewer.scene.mode !== Cesium.SceneMode.SCENE2D;
    }

    const handler = () => {
      const mode = viewer.scene.mode;
      setSceneMode(mode);
      sceneModeRef.current = mode;
      if (tetherCollectionRef.current) {
        tetherCollectionRef.current.show = mode !== Cesium.SceneMode.SCENE2D;
      }
      if (trackedTetherCollectionRef.current) {
        trackedTetherCollectionRef.current.show =
          mode !== Cesium.SceneMode.SCENE2D;
      }

      // Avoid the Cesium terrain triangulation crash during 3D→2D morph.
      if (mode === Cesium.SceneMode.SCENE2D) {
        viewer.terrainProvider = new Cesium.EllipsoidTerrainProvider();
      } else {
        Cesium.createWorldTerrainAsync().then((tp) => {
          viewer.terrainProvider = tp;
        });
      }
    };

    viewer.scene.morphComplete.addEventListener(handler);
    return () => {
      viewer.scene.morphComplete.removeEventListener(handler);
    };
  }, [viewer]);

  // Tracked entity sync. The property swap runs synchronously inside the
  // handler so Cesium's camera follow reads the CallbackPositionProperty on
  // the very next frame — without this, the camera locks onto a stale
  // ConstantPositionProperty for one render tick before the React effect
  // catches up.
  useEffect(() => {
    if (!viewer) return;
    const handler = () => {
      const tracked = viewer.trackedEntity;
      const next =
        tracked?.id &&
        typeof tracked.id === "string" &&
        tracked.id.startsWith("aircraft-")
          ? tracked.id.replace("aircraft-", "")
          : null;
      const prev = trackedIcaoRef.current;
      if (prev === next) return;
      syncTrackedTether(null);

      const is2D = sceneModeRef.current === Cesium.SceneMode.SCENE2D;
      // Any pending zoom correction belongs to the outgoing session.
      trackZoomWatcherRef.current?.();
      trackZoomWatcherRef.current = null;

      viewer.entities.suspendEvents();
      try {
        if (prev) {
          const entity = entitiesRef.current.get(prev);
          const baseline = aircraftInterpolation.getBaseline(prev);
          if (entity && baseline) {
            applyGraphics(entity, baseline, false, is2D);
            const position = baselineCartesian(baseline);
            const prop = new Cesium.ConstantPositionProperty(position);
            positionPropsRef.current.set(prev, prop);
            entity.position = prop;
            entity.orientation = undefined;
            setTetherPosition(prev, entity, position, baseline.onGround);
          }
        }
        if (next) {
          const entity = entitiesRef.current.get(next);
          const baseline = aircraftInterpolation.getBaseline(next);
          if (entity && baseline) {
            const position = baselineCartesian(baseline);
            applyGraphics(entity, baseline, true, is2D);
            entity.position = makeTrackedPosition(next);
            entity.orientation = is2D
              ? undefined
              : makeTrackedOrientation(next);
            positionPropsRef.current.delete(next);
            setTetherPosition(next, entity, position, baseline.onGround);
            syncTrackedTether(next, entity, position, baseline.onGround);
            if (is2D) {
              trackZoomWatcherRef.current = frameTracked2D(viewer, entity);
            }
          }
        }
      } finally {
        viewer.entities.resumeEvents();
      }

      trackedIcaoRef.current = next;
      setTrackedIcao(next);
    };
    viewer.trackedEntityChanged.addEventListener(handler);
    handler();
    return () => {
      viewer.trackedEntityChanged.removeEventListener(handler);
      trackZoomWatcherRef.current?.();
      trackZoomWatcherRef.current = null;
    };
  }, [setTetherPosition, syncTrackedTether, viewer]);

  // Selected entity sync
  useEffect(() => {
    if (!viewer) return;
    const handler = () => {
      const sel = viewer.selectedEntity;
      if (
        sel?.id &&
        typeof sel.id === "string" &&
        sel.id.startsWith("aircraft-")
      ) {
        setSelectedIcao(sel.id.replace("aircraft-", ""));
      } else {
        setSelectedIcao(null);
      }
    };
    viewer.selectedEntityChanged.addEventListener(handler);
    handler();
    return () => {
      viewer.selectedEntityChanged.removeEventListener(handler);
    };
  }, [viewer]);

  // Imperative batch application — the hot path. Touches only the entities
  // mentioned in `fixes`. Regional batches additionally sweep entities (and
  // their baselines) that no source has refreshed within STALE_ENTITY_MS.
  const applyBatch = useCallback(
    (fixes: AircraftState[], source: "regional" | "track") => {
      if (!viewer) return;
      const is2D = sceneModeRef.current === Cesium.SceneMode.SCENE2D;
      const trackedIcaoLocal = trackedIcaoRef.current;
      const globe = viewer.scene.globe;
      const now = performance.now();

      viewer.entities.suspendEvents();
      try {
        for (const ac of fixes) {
          if (ac.latitude === null || ac.longitude === null) continue;
          lastSeenRef.current.set(ac.icao24, now);
          visualsRef.current.set(ac.icao24, {
            typecode: ac.typecode,
            iconType: ac.iconType,
            onGround: ac.onGround,
            trueTrack: ac.trueTrack,
          });

          const isTracked = ac.icao24 === trackedIcaoLocal;
          let entity = entitiesRef.current.get(ac.icao24);
          const position = aircraftCartesian(ac, globe);

          if (!entity) {
            entity = viewer.entities.getOrCreateEntity(`aircraft-${ac.icao24}`);
            entitiesRef.current.set(ac.icao24, entity);
            entity.name = ac.callsign || ac.icao24;
            updateDescription(entity, ac);
            applyGraphics(entity, ac, isTracked, is2D);

            if (isTracked) {
              entity.position = makeTrackedPosition(ac.icao24);
              if (!is2D) {
                entity.orientation = makeTrackedOrientation(ac.icao24);
              }
            } else {
              const prop = new Cesium.ConstantPositionProperty(position);
              positionPropsRef.current.set(ac.icao24, prop);
              entity.position = prop;
            }
            setTetherPosition(ac.icao24, entity, position, ac.onGround);
            continue;
          }

          // Existing entity. Keep cheap metadata fresh.
          entity.name = ac.callsign || ac.icao24;
          updateDescription(entity, ac);

          if (isTracked) {
            // Tracked entity reads interpolation each frame via
            // CallbackPositionProperty. Updating the baseline (already done
            // by the data hook) is sufficient for position, but the model's
            // height reference must still flip on a landing/takeoff so a
            // landed plane clamps to the runway instead of sinking underground.
            if (entity.model) {
              entity.model.heightReference = new Cesium.ConstantProperty(
                groundHeightReference(ac.onGround)
              );
            }
            updateMutableGraphics(entity, ac);
            setTetherPosition(ac.icao24, entity, position, ac.onGround);
            syncTrackedTether(ac.icao24, entity, position, ac.onGround);
            continue;
          }

          let prop = positionPropsRef.current.get(ac.icao24);
          if (prop) {
            prop.setValue(position);
          } else {
            // Entity was previously tracked; rebuild constant property.
            prop = new Cesium.ConstantPositionProperty(position);
            positionPropsRef.current.set(ac.icao24, prop);
            entity.position = prop;
          }

          // Update mutable visuals so heading/onGround changes show up.
          updateMutableGraphics(entity, ac);
          setTetherPosition(ac.icao24, entity, position, ac.onGround);
        }

        if (source === "regional") {
          for (const [icao, entity] of entitiesRef.current) {
            if (icao === trackedIcaoLocal) continue;
            const lastSeen = lastSeenRef.current.get(icao) ?? 0;
            if (now - lastSeen <= STALE_ENTITY_MS) continue;
            viewer.entities.remove(entity);
            entitiesRef.current.delete(icao);
            positionPropsRef.current.delete(icao);
            const tether = tethersRef.current.get(icao);
            if (tether) tetherCollectionRef.current?.remove(tether);
            tethersRef.current.delete(icao);
            visualsRef.current.delete(icao);
            lastSeenRef.current.delete(icao);
            aircraftInterpolation.remove(icao);
          }
        }
      } finally {
        viewer.entities.resumeEvents();
      }
    },
    [setTetherPosition, syncTrackedTether, viewer]
  );

  const onRegionalBatch = useCallback(
    (fixes: AircraftState[]) => applyBatch(fixes, "regional"),
    [applyBatch]
  );
  const regional = useRegionalAircraft(center, regionalEnabled, {
    onBatch: onRegionalBatch,
    preserveIcao24: trackedIcao,
    snapToGrid: snapRegionToGrid,
  });

  const onTrackUpdate = useCallback(
    (fix: AircraftState) => {
      applyBatch([fix], "track");
      // Auto-engage Cesium camera follow on the validation aircraft so the
      // tracked-entity handler swaps in CallbackPositionProperty and we get
      // smooth interpolation immediately, without needing UI to pick it.
      if (
        viewer &&
        VALIDATE_TRACK_ICAO &&
        fix.icao24.toLowerCase() === VALIDATE_TRACK_ICAO.toLowerCase() &&
        !viewer.trackedEntity
      ) {
        const entity = entitiesRef.current.get(fix.icao24);
        if (entity) viewer.trackedEntity = entity;
      }
    },
    [applyBatch, viewer]
  );

  const validateIcao = VALIDATE_TRACK_ICAO || null;
  const tracked = useTrackedAircraft(trackedIcao ?? validateIcao, {
    onUpdate: onTrackUpdate,
  });

  // Scene mode swap: rare event, repaint every entity for the new mode.
  // Position properties (Constant for non-tracked, Callback for tracked)
  // are preserved.
  const prevSceneModeRef = useRef<Cesium.SceneMode | null>(null);
  useEffect(() => {
    if (!viewer) return;
    if (prevSceneModeRef.current === sceneMode) return;
    prevSceneModeRef.current = sceneMode;
    const is2D = sceneMode === Cesium.SceneMode.SCENE2D;

    viewer.entities.suspendEvents();
    try {
      for (const [icao, entity] of entitiesRef.current) {
        const visual = visualsRef.current.get(icao);
        if (!visual) continue;
        const isTracked = icao === trackedIcaoRef.current;
        applyGraphics(entity, visual, isTracked, is2D);
        if (isTracked) {
          entity.orientation = is2D ? undefined : makeTrackedOrientation(icao);
        } else {
          entity.orientation = undefined;
        }
      }
    } finally {
      viewer.entities.resumeEvents();
    }
  }, [sceneMode, viewer]);

  return {
    sceneMode,
    trackedIcao,
    selectedIcao,
    regionalAircraft: regional.aircraft,
    activeRegionCircle: regional.activeCircle,
    status: regional.status,
    isSubscribed: regional.isActive,
    lastUpdate: Math.max(regional.lastUpdate ?? 0, tracked.lastUpdate ?? 0),
  };
}
