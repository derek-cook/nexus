import { useEffect } from "react";
import { useCesium } from "resium";
import * as Cesium from "cesium";

/**
 * Makes 2D/3D/Columbus switches non-destructive. Two Cesium behaviours fight us:
 *
 *  1. The animated morph deliberately throws the camera out to a global 0/0
 *     view — SceneTransitioner.morphFrom2DTo3D / morphFrom3DTo2D hardcode the
 *     destination whenever duration > 0. The duration-0 path instead reprojects
 *     the live camera, so the view survives.
 *  2. CesiumWidget registers `scene.morphStart -> _clearTrackedObject` at
 *     construction, so every morph drops viewer.trackedEntity (selection is
 *     left alone, which is why a tracked aircraft comes back merely selected).
 *
 * (2) can't be undone from a morphStart listener of our own: Cesium's runs
 * first, so by the time ours fires trackedEntity is already undefined. Instead
 * we bracket the picker's commands, which is the same hook Cesium itself uses
 * to clear tracking for the home button. With duration 0 the whole morph runs
 * synchronously inside the command, so afterExecute lands after morphComplete.
 */
export function SceneModeMorph() {
  const { viewer } = useCesium();

  useEffect(() => {
    if (!viewer) return;
    const picker = viewer.sceneModePicker;
    if (!picker) return;

    const viewModel = picker.viewModel;
    viewModel.duration = 0;

    // Held across a single command execution only.
    let tracked: Cesium.Entity | undefined;

    const save = () => {
      tracked = viewer.trackedEntity;
    };
    const restore = () => {
      // Re-assigning re-runs CesiumWidget's tracked-entity setup, which builds
      // a fresh EntityView for the mode we just morphed into.
      if (tracked && viewer.entities.contains(tracked)) {
        viewer.trackedEntity = tracked;
      }
      tracked = undefined;
    };

    const commands = [
      viewModel.morphTo2D,
      viewModel.morphTo3D,
      viewModel.morphToColumbusView,
    ];
    for (const command of commands) {
      command.beforeExecute.addEventListener(save);
      command.afterExecute.addEventListener(restore);
    }

    return () => {
      for (const command of commands) {
        command.beforeExecute.removeEventListener(save);
        command.afterExecute.removeEventListener(restore);
      }
    };
  }, [viewer]);

  return null;
}
