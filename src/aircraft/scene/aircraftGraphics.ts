import * as Cesium from "cesium";
import { aircraftDescription } from "../../lib/aircraftDescription";
import { getAircraftIconUrl } from "../../lib/aircraftIcons";
import {
  aircraftInterpolation,
  type AircraftBaseline,
} from "../../lib/aircraftInterpolation";
import type { AircraftState } from "../../types/aircraft";

export interface AircraftVisual {
  typecode: string | null;
  iconType: string;
  onGround: boolean;
  trueTrack: number | null;
}

// Airborne aircraft use their reported ellipsoid altitude. Landed point
// primitives are placed at the currently loaded terrain height instead of
// using CLAMP_TO_GROUND, which would make Cesium render them as larger
// generated-texture billboards.
export function aircraftCartesian(
  aircraft: AircraftState,
  globe: Cesium.Globe,
  cartographicScratch: Cesium.Cartographic
): Cesium.Cartesian3 {
  let altitude: number;
  if (aircraft.onGround) {
    Cesium.Cartographic.fromDegrees(
      aircraft.longitude!,
      aircraft.latitude!,
      0,
      cartographicScratch
    );
    altitude = globe.getHeight(cartographicScratch) ?? 0;
  } else {
    altitude = aircraft.geoAltitude ?? aircraft.baroAltitude ?? 0;
  }
  return Cesium.Cartesian3.fromDegrees(
    aircraft.longitude!,
    aircraft.latitude!,
    altitude
  );
}

export function baselineCartesian(
  baseline: AircraftBaseline
): Cesium.Cartesian3 {
  return Cesium.Cartesian3.fromDegrees(
    baseline.longitude,
    baseline.latitude,
    baseline.altitude
  );
}

export function groundHeightReference(
  onGround: boolean
): Cesium.HeightReference {
  return onGround
    ? Cesium.HeightReference.CLAMP_TO_GROUND
    : Cesium.HeightReference.NONE;
}

export function applyAircraftGraphics(
  entity: Cesium.Entity,
  visual: AircraftVisual,
  isTracked: boolean,
  is2D: boolean
): void {
  entity.billboard = undefined;
  entity.point = undefined;
  entity.model = undefined;

  if (is2D) {
    entity.billboard = new Cesium.BillboardGraphics({
      image: getAircraftIconUrl(visual.typecode, visual.iconType),
      color: visual.onGround ? Cesium.Color.GRAY : Cesium.Color.YELLOW,
      width: 32,
      height: 32,
      rotation: -Cesium.Math.toRadians(visual.trueTrack ?? 0),
      alignedAxis: Cesium.Cartesian3.UNIT_Z,
      verticalOrigin: Cesium.VerticalOrigin.CENTER,
      horizontalOrigin: Cesium.HorizontalOrigin.CENTER,
      disableDepthTestDistance: Number.POSITIVE_INFINITY,
    });
  } else if (isTracked) {
    entity.model = new Cesium.ModelGraphics({
      uri: "/models/Cesium_Air.glb",
      maximumScale: 20000,
      heightReference: groundHeightReference(visual.onGround),
    });
  } else {
    entity.point = new Cesium.PointGraphics({
      pixelSize: 6,
      color: visual.onGround ? Cesium.Color.GRAY : Cesium.Color.YELLOW,
      outlineColor: Cesium.Color.BLACK,
      outlineWidth: 1,
    });
  }
}

function setConstantValue<T>(
  property: Cesium.Property | undefined,
  value: T
): Cesium.ConstantProperty {
  if (property instanceof Cesium.ConstantProperty) {
    property.setValue(value);
    return property;
  }
  return new Cesium.ConstantProperty(value);
}

// Mutate the ConstantProperty objects Cesium already observes. Replacing them
// on every poll creates avoidable definitionChanged notifications and garbage.
export function updateMutableAircraftGraphics(
  entity: Cesium.Entity,
  visual: AircraftVisual
): void {
  const color = visual.onGround ? Cesium.Color.GRAY : Cesium.Color.YELLOW;
  if (entity.billboard) {
    entity.billboard.rotation = setConstantValue(
      entity.billboard.rotation,
      -Cesium.Math.toRadians(visual.trueTrack ?? 0)
    );
    entity.billboard.color = setConstantValue(entity.billboard.color, color);
  } else if (entity.point) {
    entity.point.color = setConstantValue(entity.point.color, color);
  }
}

export function updateAircraftDescription(
  entity: Cesium.Entity,
  aircraft: AircraftState
): void {
  const description = aircraftDescription(aircraft);
  if (entity.description instanceof Cesium.ConstantProperty) {
    entity.description.setValue(description);
  } else {
    entity.description = new Cesium.ConstantProperty(description);
  }
}

export function makeTrackedPosition(
  icao24: string
): Cesium.CallbackPositionProperty {
  return new Cesium.CallbackPositionProperty((time, result) => {
    if (!time) return undefined;
    const position = aircraftInterpolation.getInterpolatedPosition(
      icao24,
      time
    );
    if (!position) return undefined;
    return Cesium.Cartesian3.fromDegrees(
      position.longitude,
      position.latitude,
      position.altitude,
      undefined,
      result
    );
  }, false);
}

export function makeTrackedOrientation(
  icao24: string
): Cesium.CallbackProperty {
  const cartesianScratch = new Cesium.Cartesian3();
  const headingPitchRollScratch = new Cesium.HeadingPitchRoll();

  return new Cesium.CallbackProperty((time, result) => {
    if (!time) return undefined;
    const position = aircraftInterpolation.getInterpolatedPosition(
      icao24,
      time
    );
    const baseline = aircraftInterpolation.getBaseline(icao24);
    if (!position || !baseline) return undefined;

    Cesium.Cartesian3.fromDegrees(
      position.longitude,
      position.latitude,
      position.altitude,
      undefined,
      cartesianScratch
    );
    headingPitchRollScratch.heading = Cesium.Math.toRadians(
      (baseline.trueTrack ?? 0) - 90
    );
    headingPitchRollScratch.pitch = 0;
    headingPitchRollScratch.roll = 0;
    return Cesium.Transforms.headingPitchRollQuaternion(
      cartesianScratch,
      headingPitchRollScratch,
      undefined,
      undefined,
      result
    );
  }, false);
}
