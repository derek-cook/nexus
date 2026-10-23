import * as Cesium from "cesium";

const PROJECTION_SECONDS = 20;
const MIN_VECTOR_METERS = 500;
const MAX_VECTOR_METERS = 8_000;
const MIN_VISIBLE_SPEED_MPS = 5;

interface HeadingVector {
  line: Cesium.Polyline;
  eligible: boolean;
}

function makeArrowMaterial(): Cesium.Material {
  return Cesium.Material.fromType(Cesium.Material.PolylineArrowType, {
    color: Cesium.Color.YELLOW.withAlpha(0.9),
  });
}

// Batch-updated world-space heading vectors. Their length represents twenty
// seconds of travel, clamped so slow aircraft remain legible and fast aircraft
// do not dominate the scene.
export class AircraftHeadingLayer {
  readonly #viewer: Cesium.Viewer;
  readonly #collection: Cesium.PolylineCollection;
  readonly #vectors = new Map<string, HeadingVector>();
  readonly #normalScratch = new Cesium.Cartesian3();
  readonly #eastScratch = new Cesium.Cartesian3();
  readonly #northScratch = new Cesium.Cartesian3();
  readonly #eastOffsetScratch = new Cesium.Cartesian3();
  readonly #northOffsetScratch = new Cesium.Cartesian3();
  #trackedIcao: string | null = null;

  constructor(viewer: Cesium.Viewer) {
    this.#viewer = viewer;
    this.#collection = viewer.scene.primitives.add(
      new Cesium.PolylineCollection()
    );
    this.setVisible(viewer.scene.mode !== Cesium.SceneMode.SCENE2D);
  }

  update(
    icao24: string,
    entity: Cesium.Entity,
    position: Cesium.Cartesian3,
    trueTrack: number | null,
    velocity: number | null,
    onGround: boolean
  ): void {
    const existing = this.#vectors.get(icao24);
    const eligible =
      !onGround &&
      trueTrack !== null &&
      velocity !== null &&
      velocity >= MIN_VISIBLE_SPEED_MPS;

    if (!eligible) {
      if (existing) {
        existing.eligible = false;
        existing.line.show = false;
      }
      return;
    }

    const positions = existing?.line.positions ?? [
      new Cesium.Cartesian3(),
      new Cesium.Cartesian3(),
    ];
    this.#updatePositions(positions, position, trueTrack, velocity);

    if (existing) {
      existing.eligible = true;
      existing.line.positions = positions;
      existing.line.show = this.#trackedIcao !== icao24;
      return;
    }

    this.#vectors.set(icao24, {
      eligible: true,
      line: this.#collection.add({
        id: entity,
        material: makeArrowMaterial(),
        positions,
        show: this.#trackedIcao !== icao24,
        width: 8,
      }),
    });
  }

  setTracked(icao24: string | null): void {
    if (this.#trackedIcao === icao24) return;
    if (this.#trackedIcao) {
      const previous = this.#vectors.get(this.#trackedIcao);
      if (previous) previous.line.show = previous.eligible;
    }
    if (icao24) {
      const next = this.#vectors.get(icao24);
      if (next) next.line.show = false;
    }
    this.#trackedIcao = icao24;
  }

  remove(icao24: string): void {
    const vector = this.#vectors.get(icao24);
    if (vector) this.#collection.remove(vector.line);
    this.#vectors.delete(icao24);
  }

  setVisible(visible: boolean): void {
    this.#collection.show = visible;
  }

  destroy(): void {
    this.#vectors.clear();
    if (!this.#collection.isDestroyed()) {
      this.#viewer.scene.primitives.remove(this.#collection);
    }
  }

  #updatePositions(
    positions: Cesium.Cartesian3[],
    position: Cesium.Cartesian3,
    trueTrack: number,
    velocity: number
  ): void {
    Cesium.Cartesian3.clone(position, positions[0]);

    const ellipsoid = this.#viewer.scene.globe.ellipsoid;
    ellipsoid.geodeticSurfaceNormal(position, this.#normalScratch);
    Cesium.Cartesian3.cross(
      Cesium.Cartesian3.UNIT_Z,
      this.#normalScratch,
      this.#eastScratch
    );
    if (
      Cesium.Cartesian3.magnitudeSquared(this.#eastScratch) <
      Cesium.Math.EPSILON12
    ) {
      Cesium.Cartesian3.cross(
        Cesium.Cartesian3.UNIT_X,
        this.#normalScratch,
        this.#eastScratch
      );
    }
    Cesium.Cartesian3.normalize(this.#eastScratch, this.#eastScratch);
    Cesium.Cartesian3.cross(
      this.#normalScratch,
      this.#eastScratch,
      this.#northScratch
    );

    const radians = Cesium.Math.toRadians(trueTrack);
    const length = Cesium.Math.clamp(
      velocity * PROJECTION_SECONDS,
      MIN_VECTOR_METERS,
      MAX_VECTOR_METERS
    );
    Cesium.Cartesian3.multiplyByScalar(
      this.#eastScratch,
      Math.sin(radians) * length,
      this.#eastOffsetScratch
    );
    Cesium.Cartesian3.multiplyByScalar(
      this.#northScratch,
      Math.cos(radians) * length,
      this.#northOffsetScratch
    );
    Cesium.Cartesian3.add(
      this.#eastOffsetScratch,
      this.#northOffsetScratch,
      positions[1]!
    );
    Cesium.Cartesian3.add(position, positions[1]!, positions[1]!);
  }
}
