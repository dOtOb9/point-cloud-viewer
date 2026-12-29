import type { Projection } from "./projection";
import type { Vec3 } from "./up-axis";

export interface GroundArea {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface ShownMapArea extends GroundArea {
  unitsPerPixel: number;
}

export interface MapPlane {
  height: number;
  within: GroundArea | null;
}

interface CloudBounds {
  boundsMin: Vec3;
  boundsMax: Vec3;
}

const SURROUNDINGS_ACROSS_PX = 1024;
const NEARBY_VIEW_WIDTHS = 1.5;

export function groundUnderClouds(clouds: readonly CloudBounds[]): { height: number; around: GroundArea } | null {
  if (clouds.length === 0) return null;
  const lowest = (axis: number) => Math.min(...clouds.map((cloud) => cloud.boundsMin[axis]));
  const highest = (axis: number) => Math.max(...clouds.map((cloud) => cloud.boundsMax[axis]));
  const margin = Math.max(highest(0) - lowest(0), highest(1) - lowest(1));
  return {
    height: lowest(2),
    around: { minX: lowest(0) - margin, minY: lowest(1) - margin, maxX: highest(0) + margin, maxY: highest(1) + margin },
  };
}

export function overlaps(a: GroundArea, b: GroundArea): boolean {
  return a.minX < b.maxX && b.minX < a.maxX && a.minY < b.maxY && b.minY < a.maxY;
}

export function areaOfCorners(corners: readonly number[]): GroundArea {
  const xs = [corners[0], corners[2], corners[4], corners[6]];
  const ys = [corners[1], corners[3], corners[5], corners[7]];
  return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
}

export function mapAreasIn3d(
  around: GroundArea,
  target: readonly [number, number, number],
  halfViewSizeAtTarget: number,
  unitsPerPixelAtTarget: number,
): ShownMapArea[] {
  const surroundings = {
    ...around,
    unitsPerPixel: Math.max(around.maxX - around.minX, around.maxY - around.minY) / SURROUNDINGS_ACROSS_PX,
  };
  const reach = halfViewSizeAtTarget * NEARBY_VIEW_WIDTHS;
  const nearby = {
    minX: Math.max(around.minX, target[0] - reach),
    minY: Math.max(around.minY, target[1] - reach),
    maxX: Math.min(around.maxX, target[0] + reach),
    maxY: Math.min(around.maxY, target[1] + reach),
    unitsPerPixel: unitsPerPixelAtTarget,
  };
  const targetIsAway = nearby.minX >= nearby.maxX || nearby.minY >= nearby.maxY;
  if (targetIsAway || nearby.unitsPerPixel >= surroundings.unitsPerPixel) return [surroundings];
  return [surroundings, nearby];
}

export function seesGroundFromAbove(projection: Projection["mode"], eye: readonly number[], target: readonly number[], height: number): boolean {
  return projection === "orthographic" ? eye[2] > target[2] : eye[2] > height;
}
