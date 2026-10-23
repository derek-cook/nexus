import * as Cesium from "cesium";

// In 2D the orthographic frustum width is the camera height.
const TRACK_2D_HEIGHT = 15_000;

function set2DZoom(camera: Cesium.Camera, canvas: HTMLCanvasElement): void {
  const frustum = camera.frustum;
  if (!(frustum instanceof Cesium.OrthographicOffCenterFrustum)) return;
  const right = frustum.right ?? 0;
  const top = frustum.top ?? 0;
  const ratio =
    right > 0 ? top / right : canvas.clientHeight / canvas.clientWidth;
  frustum.right = TRACK_2D_HEIGHT / 2;
  frustum.left = -frustum.right;
  frustum.top = frustum.right * ratio;
  frustum.bottom = -frustum.top;
}

// Cesium frames a newly tracked 2D billboard to its zero-radius bounding
// sphere, resulting in a street-level view. Watch only until that framing pass
// lands, repair the frustum in the same frame, and then remove the listener.
export function frameTracked2D(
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
    if (framed) set2DZoom(viewer.camera, viewer.scene.canvas);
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
