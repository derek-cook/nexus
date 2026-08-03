import { useEffect, useRef } from "react";
import { useCesium } from "resium";
import * as Cesium from "cesium";
import { projectPosition } from "../lib/geoMath";
import type { RegionCircle } from "../region-key";

const METERS_PER_NAUTICAL_MILE = 1852;
const REGION_COLOR = Cesium.Color.CYAN;
const CIRCLE_SEGMENTS = 128;

interface RegionIndicatorProps {
  circle: RegionCircle | null;
}

function circlePositions(circle: RegionCircle): Cesium.Cartesian3[] {
  const radiusMeters = circle.radiusNm * METERS_PER_NAUTICAL_MILE;
  const positions: Cesium.Cartesian3[] = [];

  for (let i = 0; i < CIRCLE_SEGMENTS; i++) {
    const point = projectPosition(
      { latitude: circle.lat, longitude: circle.lon },
      { speed: radiusMeters, heading: (i / CIRCLE_SEGMENTS) * 360 },
      1
    );
    positions.push(
      Cesium.Cartesian3.fromDegrees(point.longitude, point.latitude)
    );
  }

  return positions;
}

function makeCirclePrimitive(
  circle: RegionCircle
): Cesium.GroundPolylinePrimitive {
  return new Cesium.GroundPolylinePrimitive({
    geometryInstances: new Cesium.GeometryInstance({
      geometry: new Cesium.GroundPolylineGeometry({
        positions: circlePositions(circle),
        width: 2,
        loop: true,
      }),
      attributes: {
        color: Cesium.ColorGeometryInstanceAttribute.fromColor(REGION_COLOR),
      },
    }),
    appearance: new Cesium.PolylineColorAppearance({
      translucent: false,
    }),
    allowPicking: false,
  });
}

export function RegionIndicator({ circle }: RegionIndicatorProps) {
  const { viewer } = useCesium();
  const pointRef = useRef<Cesium.PointPrimitive | null>(null);
  const circleRef = useRef<Cesium.GroundPolylinePrimitive | null>(null);

  // Scene primitives stay outside DataSourceDisplay, whose readiness can pause
  // the simulation clock used by tracked-aircraft CallbackPositionProperty.
  useEffect(() => {
    if (!viewer) return;

    const collection = viewer.scene.primitives.add(
      new Cesium.PointPrimitiveCollection()
    );
    pointRef.current = collection.add({
      show: false,
      pixelSize: 12,
      color: REGION_COLOR,
      outlineColor: Cesium.Color.BLACK,
      outlineWidth: 2,
      disableDepthTestDistance: Number.POSITIVE_INFINITY,
    });

    return () => {
      if (circleRef.current) {
        viewer.scene.groundPrimitives.remove(circleRef.current);
        circleRef.current = null;
      }
      viewer.scene.primitives.remove(collection);
      pointRef.current = null;
    };
  }, [viewer]);

  useEffect(() => {
    if (!viewer || !pointRef.current) return;

    if (circleRef.current) {
      viewer.scene.groundPrimitives.remove(circleRef.current);
      circleRef.current = null;
    }

    if (!circle) {
      pointRef.current.show = false;
      return;
    }

    pointRef.current.position = Cesium.Cartesian3.fromDegrees(
      circle.lon,
      circle.lat,
      1
    );
    pointRef.current.show = true;
    circleRef.current = viewer.scene.groundPrimitives.add(
      makeCirclePrimitive(circle)
    );
  }, [circle, viewer]);

  return null;
}
