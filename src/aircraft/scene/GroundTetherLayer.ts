import * as Cesium from "cesium";

interface TrackedTether {
  icao24: string;
  entity: Cesium.Entity;
  line: Cesium.Polyline | null;
  dot: Cesium.PointPrimitive | null;
  onGround: boolean;
}

function updatePositions(
  positions: Cesium.Cartesian3[],
  position: Cesium.Cartesian3,
  globe: Cesium.Globe,
  cartographicScratch: Cesium.Cartographic
): void {
  Cesium.Cartesian3.clone(position, positions[0]);
  const ground = Cesium.Cartographic.fromCartesian(
    position,
    globe.ellipsoid,
    cartographicScratch
  );
  Cesium.Cartesian3.fromRadians(
    ground.longitude,
    ground.latitude,
    globe.getHeight(ground) ?? 0,
    globe.ellipsoid,
    positions[1]
  );
}

function makeMaterial(): Cesium.Material {
  // PolylineCollection owns and destroys its materials, so each line needs its
  // own instance rather than sharing one destroyable material object.
  return Cesium.Material.fromType(Cesium.Material.ColorType, {
    color: Cesium.Color.WHITE.withAlpha(0.35),
  });
}

// Regional lines update only when a data batch arrives. The single tracked
// line lives in a separate collection and is the only line touched per frame,
// avoiding rebuilds of the large static collection's vertex buffer.
export class GroundTetherLayer {
  readonly #viewer: Cesium.Viewer;
  readonly #regionalCollection: Cesium.PolylineCollection;
  readonly #trackedCollection: Cesium.PolylineCollection;
  readonly #regionalDotCollection: Cesium.PointPrimitiveCollection;
  readonly #trackedDotCollection: Cesium.PointPrimitiveCollection;
  readonly #regionalLines = new Map<string, Cesium.Polyline>();
  readonly #regionalDots = new Map<string, Cesium.PointPrimitive>();
  readonly #cartographicScratch = new Cesium.Cartographic();
  readonly #aircraftPositionScratch = new Cesium.Cartesian3();
  readonly #trackedCartographicScratch = new Cesium.Cartographic();
  readonly #removePreUpdate: Cesium.Event.RemoveCallback;
  #tracked: TrackedTether | null = null;

  constructor(viewer: Cesium.Viewer) {
    this.#viewer = viewer;
    this.#regionalCollection = viewer.scene.primitives.add(
      new Cesium.PolylineCollection()
    );
    this.#trackedCollection = viewer.scene.primitives.add(
      new Cesium.PolylineCollection()
    );
    this.#regionalDotCollection = viewer.scene.primitives.add(
      new Cesium.PointPrimitiveCollection({
        blendOption: Cesium.BlendOption.TRANSLUCENT,
      })
    );
    this.#trackedDotCollection = viewer.scene.primitives.add(
      new Cesium.PointPrimitiveCollection({
        blendOption: Cesium.BlendOption.TRANSLUCENT,
      })
    );
    this.setVisible(viewer.scene.mode !== Cesium.SceneMode.SCENE2D);

    this.#removePreUpdate = viewer.scene.preUpdate.addEventListener(
      (_scene, time) => this.#updateTrackedPosition(time)
    );
  }

  update(
    icao24: string,
    entity: Cesium.Entity,
    position: Cesium.Cartesian3,
    onGround: boolean
  ): void {
    const existing = this.#regionalLines.get(icao24);
    const existingDot = this.#regionalDots.get(icao24);
    if (onGround) {
      if (existing) existing.show = false;
      if (existingDot) existingDot.show = false;
      return;
    }

    const positions = existing?.positions ?? [
      new Cesium.Cartesian3(),
      new Cesium.Cartesian3(),
    ];
    updatePositions(
      positions,
      position,
      this.#viewer.scene.globe,
      this.#cartographicScratch
    );
    const groundPosition = positions[1]!;

    if (existing) {
      existing.positions = positions;
      existing.show = this.#tracked?.icao24 !== icao24;
      if (existingDot) {
        existingDot.position = groundPosition;
        existingDot.show = this.#tracked?.icao24 !== icao24;
      }
      return;
    }

    this.#regionalLines.set(
      icao24,
      this.#regionalCollection.add({
        id: entity,
        material: makeMaterial(),
        positions,
        show: this.#tracked?.icao24 !== icao24,
        width: 1,
      })
    );
    this.#regionalDots.set(
      icao24,
      this.#regionalDotCollection.add({
        id: entity,
        position: groundPosition,
        pixelSize: 7,
        color: Cesium.Color.WHITE.withAlpha(0.45),
        outlineColor: Cesium.Color.BLACK.withAlpha(0.55),
        outlineWidth: 1,
        show: this.#tracked?.icao24 !== icao24,
      })
    );
  }

  setTracked(
    icao24: string | null,
    entity?: Cesium.Entity,
    position?: Cesium.Cartesian3,
    onGround = false
  ): void {
    const current = this.#tracked;
    if (current && current.icao24 !== icao24) {
      const regionalLine = this.#regionalLines.get(current.icao24);
      const regionalDot = this.#regionalDots.get(current.icao24);
      if (regionalLine) regionalLine.show = !current.onGround;
      if (regionalDot) regionalDot.show = !current.onGround;
      if (current.line) this.#trackedCollection.remove(current.line);
      if (current.dot) this.#trackedDotCollection.remove(current.dot);
      this.#tracked = null;
    }

    if (!icao24 || !entity || !position) return;
    const regionalLine = this.#regionalLines.get(icao24);
    const regionalDot = this.#regionalDots.get(icao24);
    if (regionalLine) regionalLine.show = false;
    if (regionalDot) regionalDot.show = false;

    const sameAircraft = this.#tracked?.icao24 === icao24;
    const trackedLine = sameAircraft ? this.#tracked?.line : null;
    const trackedDot = sameAircraft ? (this.#tracked?.dot ?? null) : null;
    if (onGround) {
      if (trackedLine) this.#trackedCollection.remove(trackedLine);
      if (trackedDot) this.#trackedDotCollection.remove(trackedDot);
      this.#tracked = {
        icao24,
        entity,
        line: null,
        dot: null,
        onGround: true,
      };
      return;
    }

    const positions = trackedLine?.positions ?? [
      new Cesium.Cartesian3(),
      new Cesium.Cartesian3(),
    ];
    updatePositions(
      positions,
      position,
      this.#viewer.scene.globe,
      this.#cartographicScratch
    );
    const groundPosition = positions[1]!;
    if (trackedLine) {
      trackedLine.positions = positions;
      if (trackedDot) trackedDot.position = groundPosition;
      this.#tracked = {
        icao24,
        entity,
        line: trackedLine,
        dot: trackedDot,
        onGround: false,
      };
      return;
    }

    this.#tracked = {
      icao24,
      entity,
      line: this.#trackedCollection.add({
        id: entity,
        material: makeMaterial(),
        positions,
        width: 1,
      }),
      dot: this.#trackedDotCollection.add({
        id: entity,
        position: groundPosition,
        pixelSize: 7,
        color: Cesium.Color.WHITE.withAlpha(0.45),
        outlineColor: Cesium.Color.BLACK.withAlpha(0.55),
        outlineWidth: 1,
      }),
      onGround: false,
    };
  }

  remove(icao24: string): void {
    const line = this.#regionalLines.get(icao24);
    const dot = this.#regionalDots.get(icao24);
    if (line) this.#regionalCollection.remove(line);
    if (dot) this.#regionalDotCollection.remove(dot);
    this.#regionalLines.delete(icao24);
    this.#regionalDots.delete(icao24);
  }

  setVisible(visible: boolean): void {
    this.#regionalCollection.show = visible;
    this.#trackedCollection.show = visible;
    this.#regionalDotCollection.show = visible;
    this.#trackedDotCollection.show = visible;
  }

  destroy(): void {
    this.#removePreUpdate();
    this.#regionalLines.clear();
    this.#regionalDots.clear();
    this.#tracked = null;
    if (!this.#regionalCollection.isDestroyed()) {
      this.#viewer.scene.primitives.remove(this.#regionalCollection);
    }
    if (!this.#trackedCollection.isDestroyed()) {
      this.#viewer.scene.primitives.remove(this.#trackedCollection);
    }
    if (!this.#regionalDotCollection.isDestroyed()) {
      this.#viewer.scene.primitives.remove(this.#regionalDotCollection);
    }
    if (!this.#trackedDotCollection.isDestroyed()) {
      this.#viewer.scene.primitives.remove(this.#trackedDotCollection);
    }
  }

  #updateTrackedPosition(time: Cesium.JulianDate): void {
    if (!this.#trackedCollection.show || !this.#tracked?.line) return;
    const position = this.#tracked.entity.position?.getValue(
      time,
      this.#aircraftPositionScratch
    );
    if (!position) return;

    const positions = this.#tracked.line.positions;
    updatePositions(
      positions,
      position,
      this.#viewer.scene.globe,
      this.#trackedCartographicScratch
    );
    this.#tracked.line.positions = positions;
    if (this.#tracked.dot) this.#tracked.dot.position = positions[1]!;
  }
}
