import type { MapPlane } from "./map-ground";
import type { CachedNode } from "./node-cache";
import type { PointShape } from "./device-profile";
import type { Projection } from "./projection";
import type { BackgroundMode } from "./sky";
import type { Vec3 } from "./up-axis";

export interface NodePointStyle {
  shape: PointShape;
  sizePx: number;
}

export interface PointRun {
  firstPoint: number;
  pointCount: number;
}

export interface NodePortion {
  drawnPoints: number;
  runs: readonly PointRun[];
  shareAtUnitDepth: number;
  shareCoveredByAncestors: number;
}

export interface DrawFrameOptions {
  backgroundMode: BackgroundMode;
  gridEnabled: boolean;
  mapPlane: MapPlane | null;
  gridCellSize: number;
  gridFadeDistance: number;
  gridGroundHeight: number;
  edlEnabled: boolean;
  edlStrength: number;
  edlRadiusPx: number;
  canvasPixelsPerCssPixel: number;
  nodePortion: (node: CachedNode) => NodePortion;
  nodeStyle: (node: CachedNode) => NodePointStyle;
  cameraEye: readonly [number, number, number];
  cameraTarget: readonly [number, number, number];
  upAxis: Vec3;
  projection: Projection;
  nowMs: number;
  fadeEnabled: boolean;
}
