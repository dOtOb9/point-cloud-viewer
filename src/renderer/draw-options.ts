import type { MapArea } from "./map-tile-layout";
import type { CachedNode } from "./node-cache";
import type { PointShape } from "./device-profile";
import type { Projection } from "./projection";
import type { BackgroundMode } from "./sky";
import type { Vec3 } from "./up-axis";

export interface NodePointStyle {
  shape: PointShape;
  sizePx: number;
}

export interface DrawFrameOptions {
  backgroundMode: BackgroundMode;
  gridEnabled: boolean;
  mapArea: MapArea | null;
  gridCellSize: number;
  gridFadeDistance: number;
  gridGroundHeight: number;
  edlEnabled: boolean;
  edlStrength: number;
  edlRadiusPx: number;
  renderScale: number;
  nodeStyle: (node: CachedNode) => NodePointStyle;
  cameraEye: readonly [number, number, number];
  cameraTarget: readonly [number, number, number];
  upAxis: Vec3;
  projection: Projection;
  nowMs: number;
  fadeEnabled: boolean;
}
