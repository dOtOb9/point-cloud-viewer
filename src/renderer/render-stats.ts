import type { BackgroundMode } from "./sky";
import type { PointShape } from "./device-profile";
import type { ViewPresetId } from "./view-presets";

export interface RenderStats {
  drawnPoints: number;
  drawnNodes: number;
  loadingNodes: number;
  queuedNodes: number;
  cachedNodes: number;
  fps: number;
  pointBudget: number;
  autoPointBudgetEnabled: boolean;
  backgroundMode: BackgroundMode;
  gridEnabled: boolean;
  cameraPitch: number;
  cameraYaw: number;
  cameraUpAxis: [number, number, number];
  cameraEye: [number, number, number];
  viewPreset: ViewPresetId | null;
  cameraAnimating: boolean;
  idleBoosting: boolean;
  edlEnabled: boolean;
  edlStrength: number;
  layerCount: number;
  visibleLayerCount: number;
  renderScale: number;
  pointShape: PointShape;
  isMobile: boolean;
  pointBudgetMax: number;
  centerPriorityStrength: number;
  minCenterPriorityWeight: number;
}

export interface LayerStats {
  drawnPoints: number;
  drawnNodes: number;
  loadingNodes: number;
  queuedNodes: number;
}

export interface LoadCountsByPrefix {
  loadingCountWithPrefix(prefix: string): number;
  queuedCountWithPrefix(prefix: string): number;
}

export function layerStatsOf(
  keyPrefix: string,
  drawn: readonly { key: string; pointCount: number }[],
  loader: LoadCountsByPrefix | null,
): LayerStats {
  let drawnPoints = 0;
  let drawnNodes = 0;
  for (const node of drawn) {
    if (!node.key.startsWith(keyPrefix)) continue;
    drawnPoints += node.pointCount;
    drawnNodes++;
  }
  return {
    drawnPoints,
    drawnNodes,
    loadingNodes: loader?.loadingCountWithPrefix(keyPrefix) ?? 0,
    queuedNodes: loader?.queuedCountWithPrefix(keyPrefix) ?? 0,
  };
}
