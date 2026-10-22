import { useEffect, useRef } from "react";
import { useCesium } from "resium";
import { applyCameraView } from "../lib/cameraView";

const EMBED_CAMERA_VIEW = {
  lat: 33.4584,
  lon: -118.2649,
  height: 20_700,
  heading: 344.2,
  pitch: -23,
};

export function LaxCameraInitializer() {
  const { viewer } = useCesium();
  const appliedRef = useRef(false);

  useEffect(() => {
    if (!viewer || appliedRef.current) return;
    appliedRef.current = true;
    applyCameraView(viewer, EMBED_CAMERA_VIEW);
  }, [viewer]);

  return null;
}
