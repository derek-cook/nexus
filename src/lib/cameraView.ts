import * as Cesium from "cesium";

/**
 * Camera view <-> URL search param plumbing.
 *
 * The whole view is described by the camera's own geodetic position plus its
 * orientation. That tuple round-trips through `Camera.setView` in every scene
 * mode: setView dispatches to setView2D / setView3D / setViewCV internally, and
 * in 2D the height is mapped to and from the orthographic frustum width.
 */

export interface CameraView {
  lon: number;
  lat: number;
  /** Metres above the ellipsoid. In 2D this stands in for the zoom level. */
  height: number;
  /** Degrees clockwise from north. */
  heading: number;
  /** Degrees; -90 is straight down. */
  pitch: number;
}

export type SceneModeParam = "2d" | "3d" | "columbus";

/** Default view when the URL carries no camera params: the LAX box. */
export const LAX_LON = -118.4079;
export const LAX_LAT = 33.9416;
export const LAX_RECT = Cesium.Rectangle.fromDegrees(
  LAX_LON - 2,
  LAX_LAT - 2,
  LAX_LON + 2,
  LAX_LAT + 2
);

/**
 * LAX_RECT's corners as a closed loop, for drawing the box as a ground-clamped
 * polyline. A GroundPolylinePrimitive subdivides each segment along the surface
 * itself, so the four corners are all it needs.
 */
export const LAX_RECT_OUTLINE = Cesium.Cartesian3.fromRadiansArray([
  LAX_RECT.west, LAX_RECT.south,
  LAX_RECT.east, LAX_RECT.south,
  LAX_RECT.east, LAX_RECT.north,
  LAX_RECT.west, LAX_RECT.north,
  LAX_RECT.west, LAX_RECT.south,
]);

export function toSceneModeParam(
  mode: Cesium.SceneMode
): SceneModeParam | undefined {
  switch (mode) {
    case Cesium.SceneMode.SCENE2D:
      return "2d";
    case Cesium.SceneMode.SCENE3D:
      return "3d";
    case Cesium.SceneMode.COLUMBUS_VIEW:
      return "columbus";
    default:
      // MORPHING — transient, never worth writing to the URL.
      return undefined;
  }
}

export function fromSceneModeParam(
  param: SceneModeParam | undefined
): Cesium.SceneMode | undefined {
  switch (param) {
    case "2d":
      return Cesium.SceneMode.SCENE2D;
    case "3d":
      return Cesium.SceneMode.SCENE3D;
    case "columbus":
      return Cesium.SceneMode.COLUMBUS_VIEW;
    default:
      return undefined;
  }
}

export function isSceneModeParam(value: unknown): value is SceneModeParam {
  return value === "2d" || value === "3d" || value === "columbus";
}

/**
 * Snapshot the live camera. Returns null when the camera is in an
 * intermediate state (mid-morph, mid-resize) and reports non-finite values.
 */
export function readCameraView(viewer: Cesium.Viewer): CameraView | null {
  const camera = viewer.camera;
  const carto = camera.positionCartographic;
  if (!carto) return null;

  const view: CameraView = {
    lon: Cesium.Math.toDegrees(carto.longitude),
    lat: Cesium.Math.toDegrees(carto.latitude),
    height: carto.height,
    heading: Cesium.Math.toDegrees(camera.heading),
    pitch: Cesium.Math.toDegrees(camera.pitch),
  };

  const finite =
    Number.isFinite(view.lon) &&
    Number.isFinite(view.lat) &&
    Number.isFinite(view.height) &&
    Number.isFinite(view.heading) &&
    Number.isFinite(view.pitch);

  return finite ? view : null;
}

export function applyCameraView(viewer: Cesium.Viewer, view: CameraView): void {
  viewer.camera.setView({
    destination: Cesium.Cartesian3.fromDegrees(view.lon, view.lat, view.height),
    orientation: {
      heading: Cesium.Math.toRadians(view.heading),
      pitch: Cesium.Math.toRadians(view.pitch),
      roll: 0,
    },
  });
}

function round(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

/**
 * Quantise so the URL stays short and, more importantly, so a camera that has
 * effectively not moved produces an identical tuple — that equality check is
 * what keeps idle moveEnd events from churning the address bar.
 */
export function roundCameraView(view: CameraView): CameraView {
  return {
    lon: round(view.lon, 4), // ~11 m
    lat: round(view.lat, 4),
    height: Math.round(view.height),
    heading: round(view.heading, 1),
    pitch: round(view.pitch, 1),
  };
}

export function cameraViewsEqual(a: CameraView | null, b: CameraView): boolean {
  return (
    a !== null &&
    a.lon === b.lon &&
    a.lat === b.lat &&
    a.height === b.height &&
    a.heading === b.heading &&
    a.pitch === b.pitch
  );
}
