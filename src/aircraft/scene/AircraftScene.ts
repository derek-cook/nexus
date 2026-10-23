import * as Cesium from "cesium";
import { aircraftInterpolation } from "../../lib/aircraftInterpolation";
import type { AircraftState } from "../../types/aircraft";
import {
  aircraftCartesian,
  applyAircraftGraphics,
  baselineCartesian,
  groundHeightReference,
  makeTrackedOrientation,
  makeTrackedPosition,
  updateAircraftDescription,
  updateMutableAircraftGraphics,
  type AircraftVisual,
} from "./aircraftGraphics";
import { AircraftHeadingLayer } from "./AircraftHeadingLayer";
import { GroundTetherLayer } from "./GroundTetherLayer";
import { frameTracked2D } from "./trackedAircraft";

export type AircraftBatchSource = "regional" | "track";

interface AircraftSceneOptions {
  groundTethers: boolean;
  headingVectors: boolean;
  staleEntityMs: number;
}

// Owns all Cesium objects associated with aircraft. Callers supply data and
// high-level viewer state; this module preserves entity identity and mutates
// existing Cesium properties on the polling hot path.
export class AircraftScene {
  readonly #viewer: Cesium.Viewer;
  readonly #staleEntityMs: number;
  readonly #entities = new Map<string, Cesium.Entity>();
  readonly #positionProperties = new Map<
    string,
    Cesium.ConstantPositionProperty
  >();
  readonly #visuals = new Map<string, AircraftVisual>();
  readonly #lastSeen = new Map<string, number>();
  readonly #groundCartographicScratch = new Cesium.Cartographic();
  readonly #tethers: GroundTetherLayer | null;
  readonly #headings: AircraftHeadingLayer | null;
  #sceneMode: Cesium.SceneMode;
  #trackedIcao: string | null = null;
  #removeTrackZoomWatcher: Cesium.Event.RemoveCallback | null = null;

  constructor(viewer: Cesium.Viewer, options: AircraftSceneOptions) {
    this.#viewer = viewer;
    this.#staleEntityMs = options.staleEntityMs;
    this.#sceneMode = viewer.scene.mode;
    this.#tethers = options.groundTethers
      ? new GroundTetherLayer(viewer)
      : null;
    this.#headings = options.headingVectors
      ? new AircraftHeadingLayer(viewer)
      : null;
  }

  getEntity(icao24: string): Cesium.Entity | undefined {
    return this.#entities.get(icao24);
  }

  applyBatch(fixes: AircraftState[], source: AircraftBatchSource): void {
    const is2D = this.#sceneMode === Cesium.SceneMode.SCENE2D;
    const now = performance.now();

    this.#viewer.entities.suspendEvents();
    try {
      for (const aircraft of fixes) {
        if (aircraft.latitude === null || aircraft.longitude === null) continue;

        this.#lastSeen.set(aircraft.icao24, now);
        this.#visuals.set(aircraft.icao24, {
          typecode: aircraft.typecode,
          iconType: aircraft.iconType,
          onGround: aircraft.onGround,
          trueTrack: aircraft.trueTrack,
        });

        const isTracked = aircraft.icao24 === this.#trackedIcao;
        let entity = this.#entities.get(aircraft.icao24);
        const position = aircraftCartesian(
          aircraft,
          this.#viewer.scene.globe,
          this.#groundCartographicScratch
        );

        if (!entity) {
          entity = this.#viewer.entities.getOrCreateEntity(
            `aircraft-${aircraft.icao24}`
          );
          this.#entities.set(aircraft.icao24, entity);
          entity.name = aircraft.callsign || aircraft.icao24;
          updateAircraftDescription(entity, aircraft);
          applyAircraftGraphics(entity, aircraft, isTracked, is2D);

          if (isTracked) {
            entity.position = makeTrackedPosition(aircraft.icao24);
            entity.orientation = is2D
              ? undefined
              : makeTrackedOrientation(aircraft.icao24);
          } else {
            const property = new Cesium.ConstantPositionProperty(position);
            this.#positionProperties.set(aircraft.icao24, property);
            entity.position = property;
          }
          this.#tethers?.update(
            aircraft.icao24,
            entity,
            position,
            aircraft.onGround
          );
          this.#headings?.update(
            aircraft.icao24,
            entity,
            position,
            aircraft.trueTrack,
            aircraft.velocity,
            aircraft.onGround
          );
          if (isTracked) {
            this.#tethers?.setTracked(
              aircraft.icao24,
              entity,
              position,
              aircraft.onGround
            );
          }
          continue;
        }

        entity.name = aircraft.callsign || aircraft.icao24;
        updateAircraftDescription(entity, aircraft);

        if (isTracked) {
          if (entity.model) {
            const heightReference = groundHeightReference(aircraft.onGround);
            if (
              entity.model.heightReference instanceof Cesium.ConstantProperty
            ) {
              entity.model.heightReference.setValue(heightReference);
            } else {
              entity.model.heightReference = new Cesium.ConstantProperty(
                heightReference
              );
            }
          }
          updateMutableAircraftGraphics(entity, aircraft);
          this.#tethers?.update(
            aircraft.icao24,
            entity,
            position,
            aircraft.onGround
          );
          this.#tethers?.setTracked(
            aircraft.icao24,
            entity,
            position,
            aircraft.onGround
          );
          this.#headings?.update(
            aircraft.icao24,
            entity,
            position,
            aircraft.trueTrack,
            aircraft.velocity,
            aircraft.onGround
          );
          continue;
        }

        let property = this.#positionProperties.get(aircraft.icao24);
        if (property) {
          property.setValue(position);
        } else {
          // This entity was previously tracked. Restore its stable position
          // property once, then mutate that property on subsequent batches.
          property = new Cesium.ConstantPositionProperty(position);
          this.#positionProperties.set(aircraft.icao24, property);
          entity.position = property;
        }
        updateMutableAircraftGraphics(entity, aircraft);
        this.#tethers?.update(
          aircraft.icao24,
          entity,
          position,
          aircraft.onGround
        );
        this.#headings?.update(
          aircraft.icao24,
          entity,
          position,
          aircraft.trueTrack,
          aircraft.velocity,
          aircraft.onGround
        );
      }

      if (source === "regional") this.#removeStaleEntities(now);
    } finally {
      this.#viewer.entities.resumeEvents();
    }
  }

  // Must run synchronously from trackedEntityChanged so Cesium's next camera
  // tick sees the interpolated position property rather than a stale constant.
  setTrackedAircraft(icao24: string | null): void {
    if (this.#trackedIcao === icao24) return;
    const previousIcao = this.#trackedIcao;
    const is2D = this.#sceneMode === Cesium.SceneMode.SCENE2D;

    this.#removeTrackZoomWatcher?.();
    this.#removeTrackZoomWatcher = null;
    this.#tethers?.setTracked(null);

    this.#viewer.entities.suspendEvents();
    try {
      if (previousIcao) this.#restoreRegionalAircraft(previousIcao, is2D);
      if (icao24) this.#activateTrackedAircraft(icao24, is2D);
    } finally {
      this.#viewer.entities.resumeEvents();
    }

    this.#trackedIcao = icao24;
    this.#headings?.setTracked(icao24);
  }

  setSceneMode(mode: Cesium.SceneMode): void {
    this.#tethers?.setVisible(mode !== Cesium.SceneMode.SCENE2D);
    this.#headings?.setVisible(mode !== Cesium.SceneMode.SCENE2D);
    if (this.#sceneMode === mode) return;
    this.#sceneMode = mode;
    const is2D = mode === Cesium.SceneMode.SCENE2D;

    this.#viewer.entities.suspendEvents();
    try {
      for (const [icao24, entity] of this.#entities) {
        const visual = this.#visuals.get(icao24);
        if (!visual) continue;
        const isTracked = icao24 === this.#trackedIcao;
        applyAircraftGraphics(entity, visual, isTracked, is2D);
        entity.orientation =
          isTracked && !is2D ? makeTrackedOrientation(icao24) : undefined;
      }
    } finally {
      this.#viewer.entities.resumeEvents();
    }
  }

  destroy(): void {
    this.#removeTrackZoomWatcher?.();
    this.#removeTrackZoomWatcher = null;
    this.#tethers?.destroy();
    this.#headings?.destroy();
  }

  #restoreRegionalAircraft(icao24: string, is2D: boolean): void {
    const entity = this.#entities.get(icao24);
    const baseline = aircraftInterpolation.getBaseline(icao24);
    if (!entity || !baseline) return;

    applyAircraftGraphics(entity, baseline, false, is2D);
    const position = baselineCartesian(baseline);
    const property = new Cesium.ConstantPositionProperty(position);
    this.#positionProperties.set(icao24, property);
    entity.position = property;
    entity.orientation = undefined;
    this.#tethers?.update(icao24, entity, position, baseline.onGround);
    this.#headings?.update(
      icao24,
      entity,
      position,
      baseline.trueTrack,
      baseline.velocity,
      baseline.onGround
    );
  }

  #activateTrackedAircraft(icao24: string, is2D: boolean): void {
    const entity = this.#entities.get(icao24);
    const baseline = aircraftInterpolation.getBaseline(icao24);
    if (!entity || !baseline) return;

    const position = baselineCartesian(baseline);
    applyAircraftGraphics(entity, baseline, true, is2D);
    entity.position = makeTrackedPosition(icao24);
    entity.orientation = is2D ? undefined : makeTrackedOrientation(icao24);
    this.#positionProperties.delete(icao24);
    this.#tethers?.update(icao24, entity, position, baseline.onGround);
    this.#tethers?.setTracked(icao24, entity, position, baseline.onGround);
    this.#headings?.update(
      icao24,
      entity,
      position,
      baseline.trueTrack,
      baseline.velocity,
      baseline.onGround
    );
    if (is2D) {
      this.#removeTrackZoomWatcher = frameTracked2D(this.#viewer, entity);
    }
  }

  #removeStaleEntities(now: number): void {
    for (const [icao24, entity] of this.#entities) {
      if (icao24 === this.#trackedIcao) continue;
      const lastSeen = this.#lastSeen.get(icao24) ?? 0;
      if (now - lastSeen <= this.#staleEntityMs) continue;

      this.#viewer.entities.remove(entity);
      this.#entities.delete(icao24);
      this.#positionProperties.delete(icao24);
      this.#visuals.delete(icao24);
      this.#lastSeen.delete(icao24);
      this.#tethers?.remove(icao24);
      this.#headings?.remove(icao24);
      aircraftInterpolation.remove(icao24);
    }
  }
}
