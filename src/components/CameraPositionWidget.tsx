import { useEffect, useRef } from "react";
import { useCesium } from "resium";
import { Video } from "lucide-react";
import { readCameraView, type CameraView } from "../lib/cameraView";

// The camera moves every frame while flying or tracking; 10 Hz is as fast as
// the readout needs to be and keeps this out of the render budget.
const UPDATE_INTERVAL_MS = 100;

const ROWS = [
  { key: "lat", label: "Lat" },
  { key: "lon", label: "Lon" },
  { key: "alt", label: "Alt" },
  { key: "hdg", label: "Hdg" },
  { key: "pitch", label: "Pitch" },
] as const;

type RowKey = (typeof ROWS)[number]["key"];

function formatDegrees(value: number, positive: string, negative: string) {
  return `${Math.abs(value).toFixed(4)}° ${value >= 0 ? positive : negative}`;
}

function formatAltitude(meters: number) {
  if (Math.abs(meters) < 10_000) {
    return `${Math.round(meters).toLocaleString()} m`;
  }
  return `${(meters / 1000).toLocaleString(undefined, {
    maximumFractionDigits: 1,
  })} km`;
}

function formatRows(view: CameraView): Record<RowKey, string> {
  return {
    lat: formatDegrees(view.lat, "N", "S"),
    lon: formatDegrees(view.lon, "E", "W"),
    alt: formatAltitude(view.height),
    // Cesium reports heading in [0, 360); pad so the column stops jittering.
    hdg: `${view.heading.toFixed(1).padStart(5, "0")}°`,
    pitch: `${view.pitch.toFixed(1)}°`,
  };
}

/**
 * Live readout of where the camera is. Values are written straight into the
 * DOM from the render loop rather than through state — a camera flight would
 * otherwise re-render this component 60 times a second.
 */
export function CameraPositionWidget() {
  const { viewer } = useCesium();
  const valueRefs = useRef<Partial<Record<RowKey, HTMLSpanElement | null>>>({});

  useEffect(() => {
    if (!viewer) return;

    let lastUpdate = 0;

    const update = () => {
      const now = performance.now();
      if (now - lastUpdate < UPDATE_INTERVAL_MS) return;

      // Null mid-morph or mid-resize: hold the last good values rather than
      // flashing garbage.
      const view = readCameraView(viewer);
      if (!view) return;
      lastUpdate = now;

      const formatted = formatRows(view);
      for (const { key } of ROWS) {
        const node = valueRefs.current[key];
        if (node && node.textContent !== formatted[key]) {
          node.textContent = formatted[key];
        }
      }
    };

    update();
    viewer.scene.postRender.addEventListener(update);
    return () => {
      if (viewer.isDestroyed()) return;
      viewer.scene.postRender.removeEventListener(update);
    };
  }, [viewer]);

  return (
    <div className="pointer-events-none absolute right-4 bottom-8 z-20">
      <div className="pointer-events-auto rounded-lg border border-white/30 bg-background/85 px-3 py-2 shadow-xl backdrop-blur-md">
        <div className="mb-1.5 flex items-center gap-1.5 text-[10px] font-medium tracking-wider text-muted-foreground uppercase">
          <Video className="size-3" />
          Camera
        </div>
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 font-mono text-xs">
          {ROWS.map(({ key, label }) => (
            <div key={key} className="contents">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="text-right tabular-nums">
                <span
                  ref={(node) => {
                    valueRefs.current[key] = node;
                  }}
                >
                  —
                </span>
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}
