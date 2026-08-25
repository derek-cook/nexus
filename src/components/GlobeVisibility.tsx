import { useEffect } from "react";
import { useCesium } from "resium";
import * as Cesium from "cesium";

/**
 * `baseLayer={false}` drops the imagery layer but not the globe itself: the
 * ellipsoid surface keeps rendering in `globe.baseColor` (blue) and keeps
 * writing depth, so it floods over the photorealistic tileset once the camera
 * gets close enough to the surface. Hiding the globe is the fix.
 *
 * Hidden in 3D only. The Google tileset doesn't render in 2D/Columbus, so the
 * globe is still what draws the map there — leaving it hidden would give a
 * blank scene after a morph.
 *
 * Kept as a scene.globe.show toggle rather than the Viewer `globe={false}`
 * construction option, which makes scene.globe undefined and breaks both of
 * the above plus globe.getHeight() in useAircraftEntities.
 */
export function GlobeVisibility() {
  const { viewer } = useCesium();

  useEffect(() => {
    if (!viewer) return;
    const { scene } = viewer;

    const apply = () => {
      if (viewer.isDestroyed()) return;
      scene.globe.show = scene.mode !== Cesium.SceneMode.SCENE3D;
    };

    apply();
    // Mid-morph the mode is MORPHING, so only settle on completion.
    scene.morphComplete.addEventListener(apply);

    return () => {
      scene.morphComplete.removeEventListener(apply);
      if (!viewer.isDestroyed()) scene.globe.show = true;
    };
  }, [viewer]);

  return null;
}
