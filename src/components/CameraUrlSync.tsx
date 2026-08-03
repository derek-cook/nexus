import { useEffect, useRef } from "react";
import { useCesium } from "resium";
import { useNavigate, useSearch } from "@tanstack/react-router";
import * as Cesium from "cesium";
import {
  applyCameraView,
  cameraViewsEqual,
  LAX_RECT,
  readCameraView,
  roundCameraView,
  toSceneModeParam,
  type CameraView,
} from "../lib/cameraView";

// Matches RESNAP_DEBOUNCE_MS in useRegionalAircraft — one settle window for
// everything that reacts to the camera coming to rest.
const WRITE_DEBOUNCE_MS = 500;

const DEFAULT_HEIGHT = 500_000;

/**
 * Two halves of one concern:
 *  - on mount, place the camera from the URL (or at LAX when it carries none);
 *  - afterwards, write the camera back to the URL as the user moves it.
 *
 * The sync is deliberately one-way after mount: the apply effect is ref-gated
 * so our own writes re-render the component without ever moving the camera.
 * The cost is that browser back/forward won't restore a view; making it
 * two-way would need write-origin tracking for no real gain here.
 */
export function CameraUrlSync() {
  const { viewer } = useCesium();
  const search = useSearch({ from: "/" });
  const navigate = useNavigate({ from: "/" });

  // Read through refs so the subscription effect only depends on the viewer.
  const searchRef = useRef(search);
  searchRef.current = search;
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;

  const appliedRef = useRef(false);
  useEffect(() => {
    if (!viewer || appliedRef.current) return;
    appliedRef.current = true;

    const initial = searchRef.current;
    if (initial.lon !== undefined && initial.lat !== undefined) {
      applyCameraView(viewer, {
        lon: initial.lon,
        lat: initial.lat,
        height: initial.h ?? DEFAULT_HEIGHT,
        heading: initial.hdg ?? 0,
        pitch: initial.pitch ?? -90,
      });
    } else {
      viewer.camera.setView({ destination: LAX_RECT });
    }
  }, [viewer]);

  const lastWrittenRef = useRef<CameraView | null>(null);
  useEffect(() => {
    if (!viewer) return;

    let timer: ReturnType<typeof setTimeout> | undefined;

    const write = () => {
      if (viewer.isDestroyed()) return;
      // Mid-morph the camera is in an intermediate projection.
      if (viewer.scene.mode === Cesium.SceneMode.MORPHING) return;
      // While an aircraft is tracked the camera follows it every frame; let
      // the tracked view be transient rather than spamming the URL.
      if (viewer.trackedEntity) return;

      const mode = toSceneModeParam(viewer.scene.mode);
      if (!mode) return;

      const view = readCameraView(viewer);
      if (!view) return;

      const rounded = roundCameraView(view);
      if (
        cameraViewsEqual(lastWrittenRef.current, rounded) &&
        searchRef.current.mode === mode
      ) {
        return;
      }
      lastWrittenRef.current = rounded;

      navigateRef.current({
        search: (prev) => ({
          ...prev,
          lon: rounded.lon,
          lat: rounded.lat,
          h: rounded.height,
          hdg: rounded.heading,
          pitch: rounded.pitch,
          mode,
        }),
        replace: true,
      });
    };

    const schedule = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(write, WRITE_DEBOUNCE_MS);
    };

    viewer.camera.moveEnd.addEventListener(schedule);
    viewer.scene.morphComplete.addEventListener(schedule);

    return () => {
      if (timer) clearTimeout(timer);
      viewer.camera.moveEnd.removeEventListener(schedule);
      viewer.scene.morphComplete.removeEventListener(schedule);
    };
  }, [viewer]);

  return null;
}
